import bolt, { type SlashCommand, type BlockAction, type ViewSubmitAction } from '@slack/bolt';
const { App } = bolt;
import { VoiceProfiler } from '../tools/voice-profiler.js';
import { WeeklyImpactScheduler } from '../schedules/weekly-impact.js';
import { realSecret } from '../tools/config.js';
import { cleanLinkId } from 'elg-engine';

export interface SlackRouterConfig {
  signingSecret?: string;
  botToken?: string;
  appToken?: string;
  edgeBaseUrl?: string;
  showcaseChannelId?: string;
  shippedChannelId?: string;
  /** Set false only in tests, to skip the startup auth.test call. */
  tokenVerificationEnabled?: boolean;
}

/**
 * Normalizes a Slack user profile or handle into a clean alphanumeric slug
 * for edge redirects (e.g. "Sam Rivera" -> "sam-rivera").
 */
export function slugifyMember(nameOrHandle: string): string {
  return (
    nameOrHandle
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'member'
  );
}

/**
 * Extracts and validates URL from command arguments or text.
 */
export function sanitizeUrl(input: string): string | null {
  try {
    const clean = input.replace(/^<|>$/g, '').trim();
    const parsed = new URL(clean);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

/** Pulls an optional release=<id> token out of command text. */
export function parseReleaseArg(text: string): { releaseId?: string; rest: string[] } {
  const parts = text.trim().split(/\s+/).filter(Boolean);
  const token = parts.find((p) => /^release=/i.test(p));
  return {
    releaseId: cleanLinkId(token?.slice('release='.length)),
    rest: parts.filter((p) => p !== token),
  };
}

/** Social post hosts cannot be a tracked destination. */
export function isSocialPostUrl(url: string): boolean {
  return /(^|\.)(linkedin\.com|lnkd\.in|twitter\.com|x\.com)$/i.test(
    new URL(url).hostname.replace(/\.+$/, ''),
  );
}

export interface HarvestedDraft {
  originalQuote: string;
  authorId: string;
  memberSlug: string;
  discussionUrl: string;
  postBody: string; // Strictly link-free, at most 300 words
  firstComment: string; // Contains attributed personal shortlink
  wordCount: number;
  belowTarget: boolean; // Under the 150-word soft target; the draft is never padded to reach it
}

export interface HarvestResult {
  success: boolean;
  reason?: string;
  draft?: HarvestedDraft;
  comment?: any;
}

/**
 * Parses and extracts a Slack thread timestamp from slash command text, message URL, or fallback thread_ts.
 */
export function parseThreadTimestamp(rawInput?: string, fallbackThreadTs?: string): string | null {
  if (rawInput && rawInput.trim().length > 0) {
    const text = rawInput.trim();

    // Check for explicit query parameter thread_ts=1712345678.123456
    const queryMatch = text.match(/[?&]thread_ts=([0-9]+(?:\.[0-9]+)?)/i);
    if (queryMatch) {
      return queryMatch[1];
    }

    // Check for Slack permalink pattern: /archives/C.../p1712345678123456
    const permalinkMatch = text.match(/\/archives\/[A-Z0-9]+\/p([0-9]{10})([0-9]{6})/i);
    if (permalinkMatch) {
      return `${permalinkMatch[1]}.${permalinkMatch[2]}`;
    }

    // Check for standard timestamp format: 1712345678.123456 or 400.1
    const tsMatch = text.match(/\b([0-9]+(?:\.[0-9]+)?)\b/);
    if (tsMatch) {
      return tsMatch[1];
    }

    // Check for integer timestamp p1712345678123456 without URL
    const pMatch = text.match(/^p?([0-9]{10})([0-9]{6})$/i);
    if (pMatch) {
      return `${pMatch[1]}.${pMatch[2]}`;
    }
  }

  if (fallbackThreadTs && fallbackThreadTs.trim().length > 0) {
    return fallbackThreadTs.trim();
  }

  return null;
}

/**
 * Strips corporate buzzwords, rhetorical hooks, and forbidden emojis from text.
 */
export function sanitizeInsightText(rawText: string): string {
  let cleaned = rawText || '';

  // 1. Remove reasoning / thinking traces
  cleaned = cleaned.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  cleaned = cleaned.replace(/\[thinking\][\s\S]*?\[\/thinking\]/gi, '').trim();

  // 2. Strip forbidden emojis (🚀, 🔥, 🎉, 💪, 📈, ✨)
  cleaned = cleaned.replace(/[🚀🔥🎉💪📈✨]/gu, '');

  // 3. Strip banned marketing buzzwords and clichés
  const bannedPhrases = [
    /I am (thrilled|delighted|excited|humbled) to (announce|share)/gi,
    /game-?changer/gi,
    /paradigm shift/gi,
    /disrupt(ing)? the industry/gi,
    /synerg(y|istic)/gi,
    /revolutioniz(e|ing)/gi,
    /let that sink in\.?/gi,
    /unpacking this/gi,
    /agree\?/gi,
    /thoughts\?/gi,
    /buckle up/gi,
    /secret sauce/gi,
    /supercharge/gi,
  ];

  for (const pattern of bannedPhrases) {
    cleaned = cleaned.replace(pattern, '').replace(/\s{2,}/g, ' ');
  }

  // 4. Strip rhetorical opening hooks (e.g. "Have you ever wondered...?", "What if I told you...?")
  cleaned = cleaned.replace(
    /^(Have you ever (wondered|asked)|What if I told you|Did you know that)[^.?!]*[.?!]\s*/i,
    '',
  );

  return cleaned.trim();
}

/**
 * Neutralises Slack control sequences (<!channel>, <!here>, <!subteam^…>, <@user>)
 * so reposted user text cannot ping anyone.
 */
export function escapeControlSequences(text: string): string {
  return text.replace(/<(?=[!@])/g, '&lt;');
}

/**
 * Counts words in a string.
 */
export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/** Soft target: shorter drafts are flagged via `belowTarget`, never padded with filler. */
export const WORD_TARGET_MIN = 150;
/** Hard ceiling: longer drafts are trimmed. */
export const WORD_CEILING = 300;

/**
 * Strips all external URLs from the post body (links in the body are widely reported to reduce reach).
 */
export function stripAllUrls(text: string): { cleaned: string; extractedUrls: string[] } {
  const urlRegex = /https?:\/\/[^\s)>]+/gi;
  const extractedUrls: string[] = [];

  let match;
  while ((match = urlRegex.exec(text)) !== null) {
    extractedUrls.push(match[0].replace(/[.,;]$/, ''));
  }

  // Replace markdown links [label](url) with just label
  let cleaned = text.replace(/\[([^\]]+)\]\(https?:\/\/[^\s)]+\)/gi, '$1');
  // Strip bare URLs
  cleaned = cleaned
    .replace(urlRegex, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return { cleaned, extractedUrls };
}

/**
 * Builds a link-free draft from the author's own words. No text is generated or added
 * beyond a pointer to the first comment. Longer quotes are cut at the word ceiling;
 * short ones are flagged (`belowTarget`), never padded.
 */
export function synthesizeHarvestedPostBody(rawInsight: string): {
  text: string;
  words: number;
  belowTarget: boolean;
} {
  const { cleaned } = stripAllUrls(sanitizeInsightText(rawInsight));
  const signpost = 'Original discussion linked in the first comment.';
  const room = WORD_CEILING - countWords(signpost);
  const words = cleaned.split(/\s+/).filter(Boolean);
  const quote = words.length > room ? words.slice(0, room).join(' ') + '...' : cleaned;
  const text = [quote, signpost].filter(Boolean).join('\n\n');
  const count = countWords(text);

  return { text, words: count, belowTarget: count < WORD_TARGET_MIN };
}

export class SlackChannelRouter {
  public app: InstanceType<typeof App>;
  private edgeBaseUrl: string;
  private showcaseChannelId: string;
  private shippedChannelId: string;

  constructor(config: SlackRouterConfig = {}) {
    this.edgeBaseUrl = config.edgeBaseUrl || process.env.EDGE_REDIRECT_BASE_URL || 'go.example.com';
    this.showcaseChannelId =
      config.showcaseChannelId || process.env.SLACK_SHOWCASE_CHANNEL_ID || 'showcase';
    this.shippedChannelId =
      config.shippedChannelId || process.env.SLACK_SHIPPED_CHANNEL_ID || 'shipped';

    const botToken = realSecret(config.botToken || process.env.SLACK_BOT_TOKEN);
    const appToken = realSecret(config.appToken || process.env.SLACK_APP_TOKEN);
    const signingSecret = realSecret(config.signingSecret || process.env.SLACK_SIGNING_SECRET);
    if (!botToken) {
      throw new Error('SLACK_BOT_TOKEN is required');
    }
    if (!appToken && !signingSecret) {
      throw new Error(
        'SLACK_SIGNING_SECRET (HTTP mode) or SLACK_APP_TOKEN (Socket Mode) is required',
      );
    }

    this.app = new App({
      token: botToken,
      signingSecret,
      appToken,
      socketMode: Boolean(appToken),
      tokenVerificationEnabled: config.tokenVerificationEnabled ?? true,
    });

    this.registerCommands();
    this.registerInteractions();
    this.registerModals();
    this.registerEvents();
  }

  /**
   * Generates personal edge shortlink for an employee.
   * Format: https://${edgeBaseUrl}/e/:member?url=:targetUrl
   */
  public generatePersonalShortlink(
    memberSlug: string,
    targetUrl: string,
    releaseId?: string,
  ): string {
    const encodedTarget = encodeURIComponent(targetUrl);
    const release = cleanLinkId(releaseId);
    const suffix = release ? `&rid=${release}` : '';
    return `https://${this.edgeBaseUrl}/e/${memberSlug}?url=${encodedTarget}${suffix}`;
  }

  /**
   * Resolves member slug from Slack user info.
   */
  private async resolveMemberSlug(userId: string): Promise<string> {
    try {
      const profile = await VoiceProfiler.getVoiceProfile(userId);
      if (profile?.handle) return profile.handle;

      if (!realSecret(process.env.SLACK_BOT_TOKEN)) {
        return slugifyMember(userId);
      }

      const info = await this.app.client.users.info({ user: userId });
      const handle =
        info.user?.profile?.display_name ||
        info.user?.profile?.real_name ||
        info.user?.name ||
        userId;
      return slugifyMember(handle);
    } catch {
      return slugifyMember(userId);
    }
  }

  /**
   * Register Slash Commands: /link, /angles, /showcase, /elg
   */
  private registerCommands(): void {
    // 1. /link <destination-url>: Instant personal attributed shortlink
    this.app.command('/link', async ({ command, ack, respond }: any) => {
      await ack();

      const { releaseId, rest } = parseReleaseArg(command.text);
      const validUrl = sanitizeUrl(rest.join(' '));

      if (!validUrl) {
        await respond({
          response_type: 'ephemeral',
          text: '⚠️ Please provide a valid target URL. Usage: `/link https://example.com/blog/architecture [release=v2.4]`',
        });
        return;
      }

      const memberSlug = await this.resolveMemberSlug(command.user_id);
      const shortlink = this.generatePersonalShortlink(memberSlug, validUrl, releaseId);

      await respond({
        response_type: 'ephemeral',
        blocks: [
          {
            type: 'header',
            text: {
              type: 'plain_text',
              text: '🔗 Your Personal Attributed Edge Shortlink',
              emoji: true,
            },
          },
          {
            type: 'section',
            text: {
              type: 'mrkdwn',
              text: `Here is your personal attributed shortlink for:\n*${validUrl}*\n\n\`\`\`${shortlink}\`\`\``,
            },
          },
          {
            type: 'context',
            elements: [
              {
                type: 'mrkdwn',
                text: '🛡️ *Link placement:* Links in the post body are widely reported to reduce reach. *Do not put this link in your post body.* Post your narrative link-free and drop this link in the very *first comment*!',
              },
            ],
          },
          {
            type: 'actions',
            elements: [
              {
                type: 'button',
                text: { type: 'plain_text', text: 'Request Peer Review', emoji: true },
                action_id: 'action_open_peer_review_modal',
                value: validUrl,
              },
            ],
          },
        ],
      });
    });

    // 2. /angles: not implemented (no milestone store is connected to Slack yet)
    this.app.command('/angles', async ({ ack, respond }: any) => {
      await ack();
      await respond({
        response_type: 'ephemeral',
        text: '`/angles` is not implemented yet: no milestones are connected to Slack, so there is nothing to show.',
      });
    });

    // 3. /showcase <post-url> <destination-url> [release=<id>] [reflection]:
    //    post card with thread-only constraint; teammate links wrap the destination
    this.app.command('/showcase', async ({ command, ack, respond }: any) => {
      await ack();

      const { releaseId, rest } = parseReleaseArg(command.text);
      const postUrl = sanitizeUrl(rest[0] ?? '');
      const destinationUrl = sanitizeUrl(rest[1] ?? '');
      const reflection = rest.slice(2).join(' ');

      if (!postUrl || !destinationUrl || isSocialPostUrl(destinationUrl)) {
        await respond({
          response_type: 'ephemeral',
          text: '⚠️ Provide your published post and the page it should send people to (not a LinkedIn or X URL). Usage: `/showcase https://linkedin.com/posts/... https://example.com/release [release=v2.4] [reflection]`',
        });
        return;
      }

      // Post the showcase card to the public #showcase channel
      try {
        await this.app.client.chat.postMessage({
          channel: this.showcaseChannelId,
          text: `New showcase post from <@${command.user_id}>: ${postUrl}`,
          blocks: [
            {
              type: 'header',
              text: {
                type: 'plain_text',
                text: '📢 Teammate Engineering Showcase',
                emoji: true,
              },
            },
            {
              type: 'section',
              text: {
                type: 'mrkdwn',
                text: `<@${command.user_id}> just shared a technical post about our latest shipment!\n\n*Live Post:* ${postUrl}${
                  reflection ? `\n*Author Note:* "${escapeControlSequences(reflection)}"` : ''
                }`,
              },
            },
            {
              type: 'context',
              elements: [
                {
                  type: 'mrkdwn',
                  text: '🔒 *Thread-only discussion rule:* Please keep all discussions, feedback, questions, and praise strictly inside this thread to keep #showcase clean and scannable.',
                },
              ],
            },
            {
              type: 'actions',
              elements: [
                {
                  type: 'button',
                  text: {
                    type: 'plain_text',
                    text: '🔗 Get My Attributed Link',
                    emoji: true,
                  },
                  style: 'primary',
                  action_id: 'get_attributed_link',
                  value: releaseId
                    ? JSON.stringify({ url: destinationUrl, releaseId })
                    : destinationUrl,
                },
              ],
            },
          ],
        });

        await respond({
          response_type: 'ephemeral',
          text: `✅ Your post has been showcased in <#${this.showcaseChannelId}>! Teammates can now generate personal attributed links to reshare.`,
        });
      } catch (err) {
        await respond({
          response_type: 'ephemeral',
          text: `❌ Could not post to #${this.showcaseChannelId}: ${(err as Error).message}`,
        });
      }
    });

    // 4. /elg: Settings, voice samples, snooze, and stats
    this.app.command('/elg', async ({ command, ack, respond }: any) => {
      await ack();

      const args = command.text.trim().split(/\s+/);
      const subcommand = args[0]?.toLowerCase();

      if (subcommand === 'sample') {
        const sampleText = args.slice(1).join(' ');
        if (!sampleText) {
          await respond({
            response_type: 'ephemeral',
            text: 'Please provide sample text: `/elg sample Paste 1-2 paragraphs of your authentic writing style here.`',
          });
          return;
        }

        const handle = await this.resolveMemberSlug(command.user_id);
        const profile = await VoiceProfiler.saveWritingSample(command.user_id, handle, sampleText);

        await respond({
          response_type: 'ephemeral',
          text: `✅ Saved writing sample (${profile.samples.length}/3 stored). It is only used by the library drafting method; no Slack command drafts from it yet.`,
        });
        return;
      }

      if (subcommand === 'snooze') {
        const days = parseInt(args[1], 10) || 14;
        const until = await VoiceProfiler.snoozeMember(command.user_id, days);
        await respond({
          response_type: 'ephemeral',
          text: `😴 Proactive creator DMs snoozed until ${new Date(until).toLocaleDateString()}. Slash commands such as /link remain active.`,
        });
        return;
      }

      if (subcommand === 'opt-out') {
        await VoiceProfiler.optOutMember(command.user_id);
        await respond({
          response_type: 'ephemeral',
          text: `🛑 You have opted out of proactive creator DMs. Type \`/elg opt-in\` at any time to resume.`,
        });
        return;
      }

      if (subcommand === 'opt-in') {
        await VoiceProfiler.optInMember(command.user_id);
        await respond({
          response_type: 'ephemeral',
          text: `✅ You have re-enabled proactive creator DMs for major shipments.`,
        });
        return;
      }

      // Default Help / Overview
      await respond({
        response_type: 'ephemeral',
        blocks: [
          {
            type: 'header',
            text: { type: 'plain_text', text: '⚡ elg-kit Quick Reference', emoji: true },
          },
          {
            type: 'section',
            text: {
              type: 'mrkdwn',
              text: [
                '• `/link <url>`: Get your personal attributed edge shortlink instantly.',
                '• `/angles`: Not implemented yet.',
                '• `/showcase <post-url> <destination-url>`: Share a published post; teammate links go to the destination.',
                '• `/harvest [thread_ts]`: Harvest high-signal quotes from a thread into a ready-to-share post draft.',
                '• `/elg sample <text>`: Store a writing sample (up to 3). No command drafts from it yet.',
                '• `/elg snooze <days>`: Pause proactive milestone DMs.',
                '• `/elg opt-out` / `/elg opt-in`: Manage your notification preferences.',
              ].join('\n'),
            },
          },
        ],
      });
    });

    // 5. /harvest [thread_ts]: Harvest high-signal quotes from thread and synthesize post draft
    this.app.command('/harvest', async ({ command, ack, respond }: any) => {
      await ack();
      await this.handleHarvestCommand(command, respond);
    });
  }

  /**
   * Register Block Kit Action handlers
   */
  private registerInteractions(): void {
    // Teammate clicks [ 🔗 Get My Attributed Link ] on a showcase card
    this.app.action('get_attributed_link', async ({ ack, body, respond }: any) => {
      await ack();

      const teammateId = body.user.id;
      const value: string = (body as any).actions?.[0]?.value || 'https://example.com';
      const target: { url: string; releaseId?: string } = value.startsWith('{')
        ? JSON.parse(value)
        : { url: value };
      const teammateSlug = await this.resolveMemberSlug(teammateId);
      const personalLink = this.generatePersonalShortlink(
        teammateSlug,
        target.url,
        target.releaseId,
      );

      await respond({
        response_type: 'ephemeral',
        blocks: [
          {
            type: 'section',
            text: {
              type: 'mrkdwn',
              text: `👋 Hey <@${teammateId}>! Here is *your personal attributed link* to reshare this story:\n\n\`\`\`${personalLink}\`\`\``,
            },
          },
          {
            type: 'context',
            elements: [
              {
                type: 'mrkdwn',
                text: '💡 *Remember:* When you reshare on LinkedIn/X, write your own takeaway in the post body, and drop this link in your *first comment* to preserve full reach.',
              },
            ],
          },
        ],
      });
    });

    // Button to open Peer Review modal
    this.app.action('action_open_peer_review_modal', async ({ ack, body }: any) => {
      await ack();

      const triggerId = (body as any).trigger_id;
      if (!triggerId) return;

      const prefilledDest = (body as any).actions?.[0]?.value || '';
      await this.openPeerReviewModal(triggerId, prefilledDest);
    });

    // Teammate or author clicks [ 📢 Share to #showcase ]
    this.app.action('action_share_to_showcase', async ({ ack, body, respond }: any) => {
      await ack();
      await this.handleShareToShowcase(body, respond);
    });
  }

  /**
   * Opens the [ Request Peer Review ] Modal Workflow
   */
  public async openPeerReviewModal(triggerId: string, prefilledUrl = ''): Promise<void> {
    await this.app.client.views.open({
      trigger_id: triggerId,
      view: {
        type: 'modal',
        callback_id: 'submit_peer_review_modal',
        title: {
          type: 'plain_text',
          text: 'Request Peer Review',
        },
        submit: {
          type: 'plain_text',
          text: 'Send for Review',
        },
        close: {
          type: 'plain_text',
          text: 'Cancel',
        },
        blocks: [
          {
            type: 'section',
            text: {
              type: 'mrkdwn',
              text: 'Have a colleague review your technical draft for accuracy and confidentiality before you publish to LinkedIn or X.',
            },
          },
          {
            type: 'input',
            block_id: 'block_draft',
            label: { type: 'plain_text', text: 'Proposed Post Draft' },
            element: {
              type: 'plain_text_input',
              action_id: 'input_draft_text',
              multiline: true,
              placeholder: {
                type: 'plain_text',
                text: 'Paste your draft here (keep it link-free for social algorithms)...',
              },
            },
          },
          {
            type: 'input',
            block_id: 'block_destination',
            optional: true,
            label: { type: 'plain_text', text: 'Target Destination URL' },
            element: {
              type: 'plain_text_input',
              action_id: 'input_destination_url',
              initial_value: prefilledUrl,
              placeholder: { type: 'plain_text', text: 'https://example.com/blog/...' },
            },
          },
          {
            type: 'input',
            block_id: 'block_reviewer',
            label: { type: 'plain_text', text: 'Select Peer Reviewer' },
            element: {
              type: 'users_select',
              action_id: 'select_peer_reviewer',
              placeholder: { type: 'plain_text', text: 'Choose a teammate' },
            },
          },
          {
            type: 'input',
            block_id: 'block_accuracy_checklist',
            label: { type: 'plain_text', text: 'Technical Accuracy Checklist' },
            element: {
              type: 'checkboxes',
              action_id: 'check_accuracy',
              options: [
                {
                  text: {
                    type: 'mrkdwn',
                    text: '*Architecture & Tradeoffs:* Technical decisions, constraints, and failures are accurately represented.',
                  },
                  value: 'tradeoffs_accurate',
                },
                {
                  text: {
                    type: 'mrkdwn',
                    text: '*Benchmarks Verified:* Performance numbers (e.g. P99 latency, queries/sec) are validated.',
                  },
                  value: 'benchmarks_verified',
                },
              ],
            },
          },
          {
            type: 'input',
            block_id: 'block_confidentiality_checklist',
            label: { type: 'plain_text', text: 'Confidentiality & Safety Checklist' },
            element: {
              type: 'checkboxes',
              action_id: 'check_confidentiality',
              options: [
                {
                  text: {
                    type: 'mrkdwn',
                    text: '*Customer Privacy:* No unapproved customer logos, names, or contract figures are revealed.',
                  },
                  value: 'customer_privacy',
                },
                {
                  text: {
                    type: 'mrkdwn',
                    text: '*Security & IP:* No unannounced roadmap dates, internal keys, or proprietary secrets exposed.',
                  },
                  value: 'security_safe',
                },
              ],
            },
          },
        ],
      },
    });
  }

  /**
   * Handle modal submission for [ Request Peer Review ]
   */
  private registerModals(): void {
    this.app.view('submit_peer_review_modal', async ({ ack, view, body }: any) => {
      const values = view.state.values;

      const draftText = values.block_draft?.input_draft_text?.value || '';
      const destinationUrl = values.block_destination?.input_destination_url?.value || '';
      const reviewerId = values.block_reviewer?.select_peer_reviewer?.selected_user;
      const accuracyChecks =
        values.block_accuracy_checklist?.check_accuracy?.selected_options || [];
      const confidentialityChecks =
        values.block_confidentiality_checklist?.check_confidentiality?.selected_options || [];

      // Enforce that both confidentiality checkboxes must be signed off
      if (confidentialityChecks.length < 2) {
        await ack({
          response_action: 'errors',
          errors: {
            block_confidentiality_checklist:
              'You must verify both confidentiality & security items before sending for review.',
          },
        });
        return;
      }

      await ack();

      const authorId = body.user.id;

      // Dispatch DM to reviewer
      if (reviewerId) {
        try {
          await this.app.client.chat.postMessage({
            channel: reviewerId,
            text: `Peer Review Request from <@${authorId}>`,
            blocks: [
              {
                type: 'header',
                text: {
                  type: 'plain_text',
                  text: '🔍 Pre-Publish Peer Review Request',
                  emoji: true,
                },
              },
              {
                type: 'section',
                text: {
                  type: 'mrkdwn',
                  text: `<@${authorId}> has requested your technical and confidentiality review before publishing this post:\n\n>>>${draftText}`,
                },
              },
              {
                type: 'section',
                fields: [
                  {
                    type: 'mrkdwn',
                    text: `*Accuracy Verified:* ${accuracyChecks.length}/2 signed off by author`,
                  },
                  {
                    type: 'mrkdwn',
                    text: `*Confidentiality Check:* Passed (2/2 verified)`,
                  },
                ],
              },
              {
                type: 'actions',
                elements: [
                  {
                    type: 'button',
                    text: { type: 'plain_text', text: '✅ Approve Draft', emoji: true },
                    style: 'primary',
                    action_id: 'action_approve_peer_review',
                    value: authorId,
                  },
                  {
                    type: 'button',
                    text: { type: 'plain_text', text: '💬 Suggest Edits in Thread', emoji: true },
                    action_id: 'action_suggest_edits',
                    value: authorId,
                  },
                ],
              },
            ],
          });
        } catch (err) {
          console.error('[slack] Failed to notify reviewer:', err);
        }
      }
    });
  }

  /**
   * Register Event subscriptions (e.g. reaction_added)
   */
  private registerEvents(): void {
    this.app.event('reaction_added', async ({ event }: any) => {
      await this.handleReactionAdded(event);
    });
  }

  /**
   * Identifies the highest-signal engineering comment from thread messages,
   * or retrieves and validates the message matching targetTs if specified.
   */
  public identifyHighSignalComment(messages: any[], targetTs?: string): any | null {
    if (!messages || messages.length === 0) return null;

    // Filter out bots and Slackbot system messages
    const candidates = messages.filter((m: any) => {
      if (!m || !m.text) return false;
      if (m.bot_id || m.subtype === 'bot_message' || m.user === 'USLACKBOT') return false;
      return true;
    });

    // If a specific target timestamp is provided (e.g. from reaction_added)
    if (targetTs) {
      const matched = candidates.find((m: any) => m.ts === targetTs);
      if (matched && matched.text.trim().length >= 10) {
        return matched;
      }
      // Check in raw messages as fallback
      const rawMatch = messages.find((m: any) => m.ts === targetTs);
      if (
        rawMatch &&
        !rawMatch.bot_id &&
        rawMatch.user !== 'USLACKBOT' &&
        rawMatch.text?.trim().length >= 10
      ) {
        return rawMatch;
      }
    }

    if (candidates.length === 0) return null;

    // Score candidates based on technical keywords, code blocks, length, and reactions
    const engineeringKeywordRegex =
      /(\b(latency|p99|cache|database|query|lock|crdt|architecture|benchmark|cpu|memory|throughput|refactor|migration|deploy|concurrency|cluster|sharding|protocol|kernel|deadlock|queue|io_uring|microsecond|ms|node|distributed|worker|pipeline)\b)/gi;

    let bestComment: any = null;
    let highestScore = -1;

    for (const msg of candidates) {
      const text = msg.text.trim();
      if (text.length < 15) continue;

      // Filter out low-signal conversational remarks
      if (/^(looks good|lgtm|\+1|thanks|agreed|cool|nice|ok|bump)$/i.test(text)) continue;

      let score = Math.min(40, Math.floor(text.length / 10));

      const keywordMatches = text.match(engineeringKeywordRegex);
      if (keywordMatches) {
        score += keywordMatches.length * 12;
      }

      if (text.includes('```')) {
        score += 25;
      } else if (text.includes('`')) {
        score += 10;
      }

      if (msg.reactions && Array.isArray(msg.reactions)) {
        for (const r of msg.reactions) {
          const rName = (r.name || '').toLowerCase().replace(/:/g, '');
          const isHighSignalReaction = [
            'bulb',
            '💡',
            'pushpin',
            '📌',
            'lightbulb',
            'star',
            'fire',
          ].includes(rName);
          score += (isHighSignalReaction ? 30 : 5) * (r.count || 1);
        }
      }

      if (score > highestScore) {
        highestScore = score;
        bestComment = msg;
      }
    }

    return bestComment;
  }

  /**
   * Formats a harvested technical quote into an authentic, link-free post draft (at most 300 words).
   */
  public formatHarvestedDraft(
    comment: any,
    memberSlug: string,
    discussionUrl: string,
  ): HarvestedDraft {
    const rawQuote = comment?.text || '';
    const authorId = comment?.user || 'member';

    const { text: postBody, words: wordCount, belowTarget } = synthesizeHarvestedPostBody(rawQuote);
    const personalShortlink = this.generatePersonalShortlink(memberSlug, discussionUrl);
    const firstComment = `Link to the original engineering discussion: ${personalShortlink}`;

    return {
      originalQuote: rawQuote,
      authorId,
      memberSlug,
      discussionUrl,
      postBody,
      firstComment,
      wordCount,
      belowTarget,
    };
  }

  /**
   * Retrieves replies from a thread, identifies the high-signal comment, and synthesizes a post draft.
   */
  public async harvestThreadQuotes(
    channelId: string,
    threadTs: string,
    userId: string,
  ): Promise<HarvestResult> {
    try {
      const replies = await this.app.client.conversations.replies({
        channel: channelId,
        ts: threadTs,
      });

      const messages = replies.messages || [];
      // Only the caller's own words may be drafted under their name.
      const own = messages.filter((m: any) => userId && m.user === userId);
      const comment = this.identifyHighSignalComment(own);

      if (!comment) {
        return { success: false, reason: 'no_high_signal_comment' };
      }

      const authorId = comment.user || 'member';
      const memberSlug = await this.resolveMemberSlug(authorId);

      let discussionUrl = `https://company.slack.com/archives/${channelId}/p${threadTs.replace('.', '')}`;
      try {
        const permalinkRes = await this.app.client.chat.getPermalink({
          channel: channelId,
          message_ts: comment.ts || threadTs,
        });
        if (permalinkRes?.permalink) {
          discussionUrl = permalinkRes.permalink;
        }
      } catch {}

      const draft = this.formatHarvestedDraft(comment, memberSlug, discussionUrl);

      return {
        success: true,
        draft,
        comment,
      };
    } catch (err) {
      console.error('[slack] harvestThreadQuotes failed:', err);
      return { success: false, reason: (err as Error).message };
    }
  }

  /**
   * Handles the /harvest slash command.
   */
  public async handleHarvestCommand(command: any, respond?: any): Promise<HarvestResult> {
    const targetThreadTs = parseThreadTimestamp(command.text, command.thread_ts);

    if (!targetThreadTs) {
      if (respond) {
        await respond({
          response_type: 'ephemeral',
          text: '⚠️ Please provide a thread timestamp or run `/harvest` within a thread. Usage: `/harvest [thread_ts]`',
        });
      }
      return { success: false, reason: 'missing_thread_ts' };
    }

    const harvestResult = await this.harvestThreadQuotes(
      command.channel_id,
      targetThreadTs,
      command.user_id,
    );

    if (!harvestResult.success || !harvestResult.draft || !harvestResult.comment) {
      if (respond) {
        await respond({
          response_type: 'ephemeral',
          text: `🔍 None of your own comments could be harvested from thread \`${targetThreadTs}\`. Look for technical trade-offs, architecture decisions, or benchmark numbers.`,
        });
      }
      return harvestResult;
    }

    const { draft, comment } = harvestResult;

    if (respond) {
      await respond({
        response_type: 'ephemeral',
        blocks: [
          {
            type: 'header',
            text: {
              type: 'plain_text',
              text: '💡 Thread Quote Harvested',
              emoji: true,
            },
          },
          {
            type: 'section',
            text: {
              type: 'mrkdwn',
              text: `Selected one of your comments using keyword scoring:\n\n*Original Quote:*\n>>>${comment.text}`,
            },
          },
          {
            type: 'section',
            text: {
              type: 'mrkdwn',
              text: `*Proposed Post Draft (Link-Free, ${draft.wordCount} Words${draft.belowTarget ? ', short and specific' : ''}):*\n\n${draft.postBody}${draft.belowTarget ? '\n\n_Under the 150-word target on purpose: add your own detail rather than filler._' : ''}`,
            },
          },
          {
            type: 'section',
            text: {
              type: 'mrkdwn',
              text: `*Attributed First Comment:*\n\`${draft.firstComment}\``,
            },
          },
          {
            type: 'context',
            elements: [
              {
                type: 'mrkdwn',
                text: '🛡️ *Link placement:* Links in the post body are widely reported to reduce reach. Post this narrative link-free and drop the link in your first comment.',
              },
            ],
          },
          {
            type: 'actions',
            elements: [
              {
                type: 'button',
                text: {
                  type: 'plain_text',
                  text: '📢 Share to #showcase',
                  emoji: true,
                },
                style: 'primary',
                action_id: 'action_share_to_showcase',
                value: JSON.stringify({
                  authorId: draft.authorId,
                  postBody: draft.postBody,
                  firstComment: draft.firstComment,
                  targetUrl: draft.discussionUrl,
                }),
              },
              {
                type: 'button',
                text: {
                  type: 'plain_text',
                  text: 'Request Peer Review',
                  emoji: true,
                },
                action_id: 'action_open_peer_review_modal',
                value: draft.discussionUrl,
              },
            ],
          },
        ],
      });
    }

    return harvestResult;
  }

  /**
   * Handles reaction_added events for 💡 (bulb) and 📌 (pushpin).
   * Retrieves thread replies, identifies high-signal comment, formats draft,
   * and dispatches a DM or ephemeral notification to the comment author.
   */
  public async handleReactionAdded(
    event: any,
  ): Promise<{ handled: boolean; authorId?: string; draft?: HarvestedDraft; reason?: string }> {
    const rawReaction = (event?.reaction || '').toLowerCase().replace(/:/g, '');
    const validReactions = ['bulb', '💡', 'lightbulb', 'pushpin', '📌', 'round_pushpin'];

    if (!validReactions.includes(rawReaction)) {
      return { handled: false, reason: 'ignored_reaction' };
    }

    if (event?.item?.type !== 'message' || !event.item.channel || !event.item.ts) {
      return { handled: false, reason: 'not_message' };
    }

    const channelId = event.item.channel;
    const messageTs = event.item.ts;

    let messages: any[] = [];
    try {
      const replies = await this.app.client.conversations.replies({
        channel: channelId,
        ts: messageTs,
      });
      messages = replies.messages || [];
    } catch (err) {
      console.warn('[slack] conversations.replies failed for reaction:', err);
    }

    const comment = this.identifyHighSignalComment(messages, messageTs);
    if (!comment) {
      return { handled: false, reason: 'no_high_signal_comment' };
    }

    const authorId = comment.user || event.item_user;
    if (!authorId || comment.bot_id || authorId === 'USLACKBOT') {
      return { handled: false, reason: 'bot_or_missing_author' };
    }

    if (await VoiceProfiler.isMemberSnoozedOrOptedOut(authorId)) {
      return { handled: false, reason: 'opted_out' };
    }

    const memberSlug = await this.resolveMemberSlug(authorId);

    let discussionUrl = `https://company.slack.com/archives/${channelId}/p${messageTs.replace('.', '')}`;
    try {
      const permalinkRes = await this.app.client.chat.getPermalink({
        channel: channelId,
        message_ts: comment.ts || messageTs,
      });
      if (permalinkRes?.permalink) {
        discussionUrl = permalinkRes.permalink;
      }
    } catch {}

    const draft = this.formatHarvestedDraft(comment, memberSlug, discussionUrl);

    const notificationText =
      '💡 Someone flagged your comment. Here it is, cleaned up as a starting draft (no text was generated):';

    const blocks = [
      {
        type: 'header',
        text: {
          type: 'plain_text',
          text: '💡 High-Signal Insight Harvested',
          emoji: true,
        },
      },
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `${notificationText}\n\n*Original Comment:*\n>>>${comment.text}`,
        },
      },
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `*Proposed Post Draft (Link-Free, ${draft.wordCount} Words${draft.belowTarget ? ', short and specific' : ''}):*\n\n${draft.postBody}${draft.belowTarget ? '\n\n_Under the 150-word target on purpose: add your own detail rather than filler._' : ''}`,
        },
      },
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `*First Comment (with Attributed Link):*\n\`${draft.firstComment}\``,
        },
      },
      {
        type: 'context',
        elements: [
          {
            type: 'mrkdwn',
            text: '🛡️ *Link placement:* Links in the post body are widely reported to reduce reach. Keep the post body link-free and drop the link in your first comment.',
          },
        ],
      },
      {
        type: 'actions',
        elements: [
          {
            type: 'button',
            text: {
              type: 'plain_text',
              text: '📢 Share to #showcase',
              emoji: true,
            },
            style: 'primary',
            action_id: 'action_share_to_showcase',
            value: JSON.stringify({
              authorId,
              postBody: draft.postBody,
              firstComment: draft.firstComment,
              targetUrl: discussionUrl,
            }),
          },
          {
            type: 'button',
            text: {
              type: 'plain_text',
              text: 'Request Peer Review',
              emoji: true,
            },
            action_id: 'action_open_peer_review_modal',
            value: discussionUrl,
          },
        ],
      },
    ];

    try {
      // Dispatches DM back to author of comment
      await this.app.client.chat.postMessage({
        channel: authorId,
        text: notificationText,
        blocks,
      });
    } catch (dmErr) {
      // Fall back to ephemeral message in the channel
      try {
        await this.app.client.chat.postEphemeral({
          channel: channelId,
          user: authorId,
          text: notificationText,
          blocks,
        });
      } catch (ephErr) {
        console.error('[slack] Failed to dispatch notification to author:', ephErr);
      }
    }

    return { handled: true, authorId, draft };
  }

  /**
   * Handles sharing a harvested quote to the #showcase channel.
   */
  public async handleShareToShowcase(body: any, respond?: any): Promise<void> {
    const rawVal = body.actions?.[0]?.value;
    let payload: any = {};
    try {
      payload = JSON.parse(rawVal);
    } catch {
      payload = { postBody: rawVal, authorId: body.user?.id };
    }

    const authorId = body.user?.id;
    if (!authorId || (payload.authorId && payload.authorId !== authorId)) {
      await respond?.({
        response_type: 'ephemeral',
        text: 'Only the author of a comment can share it.',
      });
      return;
    }
    const postBody = escapeControlSequences(payload.postBody || 'Engineering insight');
    const firstComment = escapeControlSequences(payload.firstComment || '');
    const targetUrl = payload.targetUrl || 'https://example.com';

    await this.app.client.chat.postMessage({
      channel: this.showcaseChannelId,
      text: `💡 Engineering insight from <@${authorId}>: ${postBody.slice(0, 100)}...`,
      blocks: [
        {
          type: 'header',
          text: {
            type: 'plain_text',
            text: '📢 Teammate Engineering Insight',
            emoji: true,
          },
        },
        {
          type: 'section',
          text: {
            type: 'mrkdwn',
            text: `<@${authorId}> shared a notable technical insight from our discussion threads:\n\n>>>${postBody}`,
          },
        },
        {
          type: 'section',
          text: {
            type: 'mrkdwn',
            text: `*Attributed Link (Comment #1):*\n\`${firstComment}\``,
          },
        },
        {
          type: 'context',
          elements: [
            {
              type: 'mrkdwn',
              text: '🔒 *Thread-only discussion rule:* Please keep all discussions, feedback, questions, and praise strictly inside this thread to keep #showcase clean and scannable.',
            },
          ],
        },
        {
          type: 'actions',
          elements: [
            {
              type: 'button',
              text: {
                type: 'plain_text',
                text: '🔗 Get My Attributed Link',
                emoji: true,
              },
              style: 'primary',
              action_id: 'get_attributed_link',
              value: targetUrl,
            },
          ],
        },
      ],
    });

    if (respond) {
      await respond({
        response_type: 'ephemeral',
        text: `✅ Shared your post draft to <#${this.showcaseChannelId}>!`,
      });
    }
  }

  /**
   * Broadcasts collective team milestone celebration notifications (replacing stack-ranked leaderboards).
   */
  public async celebrateTeamMilestone(options: {
    readsCount: number;
    postsCount: number;
    timeframe?: string;
  }): Promise<void> {
    const scheduler = new WeeklyImpactScheduler(this.app.client);
    // Counts are supplied by the caller; nothing here measures them.
    await scheduler.celebrateTeamMilestone({
      totalReads: options.readsCount,
      totalPosts: options.postsCount,
      milestoneAchieved: `${options.readsCount.toLocaleString()} link clicks ${options.timeframe || 'this week'}`,
    });
  }
}
