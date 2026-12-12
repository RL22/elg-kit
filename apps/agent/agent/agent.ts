import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import {
  executeSemanticTask,
  formatPerspectivePost,
  generateRolePrompt,
  PERSPECTIVE_ROLES,
  type PerspectiveRole,
} from 'elg-engine';
import { providerSettings, realSecret, type Provider } from './tools/config.js';
import { SignalParser, MilestoneSignal } from './tools/signal-parser.js';
import { VoiceProfiler } from './tools/voice-profiler.js';
import { SlackChannelRouter, type SlackRouterConfig } from './channels/slack.js';
import { WeeklyImpactScheduler } from './schedules/weekly-impact.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// The quickstart puts .env at the repository root (same depth from agent/ and dist/).
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

export interface PerspectiveOutput {
  role: 'builder' | 'gtm' | 'talent' | 'visionary' | 'product';
  title: string;
  postBody: string; // Strictly link-free
  firstComment: string; // Contains the attributed shortlink
  wordCount: number;
}

export type PerspectiveErrorCode = 'timeout' | 'provider_error' | 'empty_output' | 'invalid_output';

/** One entry per role. A failed role carries an error and no draft text. */
export type PerspectiveResult =
  | ({ status: 'ok' } & PerspectiveOutput)
  | {
      status: 'failed';
      role: PerspectiveRole;
      error: { code: PerspectiveErrorCode; message: string };
    };

class DraftError extends Error {
  constructor(
    public code: PerspectiveErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/** Pulls post_body out of the model's JSON reply; plain prose is accepted as-is. */
function extractPostBody(text: string): string {
  const trimmed = text
    .trim()
    .replace(/^```(?:json)?\s*|\s*```$/g, '')
    .trim();
  if (!trimmed) throw new DraftError('empty_output', 'Model returned no text');
  if (!trimmed.startsWith('{')) return trimmed;
  let body: unknown;
  try {
    body = JSON.parse(trimmed).post_body;
  } catch {
    throw new DraftError('invalid_output', 'Model returned malformed JSON');
  }
  if (typeof body !== 'string' || !body.trim()) {
    throw new DraftError('invalid_output', 'Model JSON has no post_body');
  }
  return body;
}

export interface ElgAgentConfig {
  instructionsPath?: string;
  provider?: Provider;
  apiKey?: string;
  baseUrl?: string;
  modelId?: string;
  temperature?: number;
  webhookSecret?: string;
  edgeRedirectBaseUrl?: string;
  fetchFn?: typeof fetch;
  slack?: SlackRouterConfig;
}

/**
 * Slack agent runtime for elg-kit.
 * Provider-agnostic: natively supports OpenRouter, Anthropic, OpenAI,
 * Groq, DeepSeek, Ollama, and Vercel AI Gateway.
 */
export class ElgAgent {
  public instructions: string;
  public slackRouter: SlackChannelRouter;
  public impactScheduler: WeeklyImpactScheduler;
  private provider: string;
  private apiKey?: string;
  private baseUrl?: string;
  private modelId: string;
  private temperature?: number;
  private webhookSecret?: string;
  private fetchFn?: typeof fetch;
  private edgeRedirectBaseUrl: string;

  constructor(config: ElgAgentConfig = {}) {
    // 1. Instructions loading
    const defaultInstructionsPath = path.resolve(__dirname, 'instructions.md');
    const instructionsPath = config.instructionsPath || defaultInstructionsPath;
    this.instructions = fs.existsSync(instructionsPath)
      ? fs.readFileSync(instructionsPath, 'utf-8')
      : 'Authentic engineering perspective engine. Zero corporate hype. Post body must be link-free.';

    // 2. Provider and inference resolution
    const { provider, apiKey, baseUrl, modelId } = providerSettings(config);
    this.provider = provider;
    this.apiKey = apiKey;
    this.baseUrl = baseUrl;

    this.modelId = modelId;

    this.temperature =
      config.temperature ??
      (process.env.AI_TEMPERATURE ? parseFloat(process.env.AI_TEMPERATURE) : undefined);
    this.webhookSecret = realSecret(config.webhookSecret || process.env.WEBHOOK_SECRET);
    this.fetchFn = config.fetchFn;
    this.edgeRedirectBaseUrl =
      config.edgeRedirectBaseUrl || process.env.EDGE_REDIRECT_BASE_URL || 'go.example.com';

    // 3. Initialize Channels & Schedules
    this.slackRouter = new SlackChannelRouter({
      edgeBaseUrl: this.edgeRedirectBaseUrl,
      ...config.slack,
    });
    this.impactScheduler = new WeeklyImpactScheduler(this.slackRouter.app.client);
  }

  /**
   * Anti-Cringe and Tone Post-Processing Filter.
   * Strips banned vocabulary, forbidden emojis, and verifies link-free post body.
   */
  public postProcessDraft(
    rawText: string,
    memberSlug: string,
    targetUrl: string,
  ): { postBody: string; firstComment: string; wordCount: number } {
    let cleaned = rawText;

    // 0. Strip reasoning and thinking traces (<think>...</think>, [thinking]...[/thinking])
    cleaned = cleaned.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    cleaned = cleaned.replace(/\[thinking\][\s\S]*?\[\/thinking\]/gi, '').trim();

    // 1. Strip Forbidden Emojis (🚀, 🔥, 🎉, 💪, 📈, ✨)
    cleaned = cleaned.replace(/[🚀🔥🎉💪📈✨]/gu, '');

    // 2. Strip Banned Phrases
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
    ];

    for (const pattern of bannedPhrases) {
      cleaned = cleaned.replace(pattern, '').replace(/\s{2,}/g, ' ');
    }

    // 3. Extract or ensure zero links in postBody
    const linkRegex = /https?:\/\/[^\s)]+/gi;
    const extractedLinks = cleaned.match(linkRegex) || [];
    cleaned = cleaned.replace(linkRegex, '').trim();

    // 4. Ensure signpost to first comment exists
    if (!/comments?|link below/i.test(cleaned)) {
      cleaned += '\n\nLink in the first comment.';
    }

    // 5. Generate personal shortlink for the first comment
    const personalShortlink = this.slackRouter.generatePersonalShortlink(memberSlug, targetUrl);
    const firstComment = `Details: ${personalShortlink}`;

    const words = cleaned.split(/\s+/).filter(Boolean);

    return {
      postBody: cleaned.trim(),
      firstComment,
      wordCount: words.length,
    };
  }

  /**
   * Drafts the five role perspectives for a milestone, in parallel.
   * Each role succeeds or fails on its own; a failure returns a typed error,
   * never substitute copy.
   */
  public async generatePerspectives(
    signal: MilestoneSignal,
    authorUserId?: string,
  ): Promise<PerspectiveResult[]> {
    let styleSample: string | undefined;
    let memberSlug = signal.author.handle || 'member';

    if (authorUserId) {
      styleSample = await VoiceProfiler.getVoicePromptInjection(authorUserId);
      const profile = await VoiceProfiler.getVoiceProfile(authorUserId);
      if (profile?.handle) memberSlug = profile.handle;
    }

    const draft = async (role: PerspectiveRole): Promise<PerspectiveResult> => {
      // Every signal field goes through the milestone payload so it is tagged as untrusted.
      const prompt = generateRolePrompt(
        role,
        {
          title: signal.title,
          changelogSummary: `Source: ${signal.source}\nRepository: ${signal.repository || 'unknown'}\n${signal.changelog}`,
          author: signal.author.name,
          memberSlug,
          targetUrl: signal.url,
          redirectHost: this.edgeRedirectBaseUrl,
        },
        { styleSample },
      );

      const { text } = await executeSemanticTask('workhorse', prompt, {
        system: this.instructions,
        temperature: this.temperature,
        apiKey: this.apiKey,
        baseUrl: this.baseUrl,
        provider: this.provider as any,
        modelId: this.modelId,
        maxTokens: 3500,
        fetchFn: this.fetchFn,
      });

      const formatted = formatPerspectivePost(extractPostBody(text), {
        role,
        memberSlug,
        targetUrl: signal.url,
        redirectHost: this.edgeRedirectBaseUrl,
        releaseId: signal.id,
      });
      if (!formatted.post_body) {
        throw new DraftError('empty_output', 'Nothing left after filtering');
      }

      return {
        status: 'ok',
        role,
        title: `${signal.title} (${role.toUpperCase()} perspective)`,
        postBody: formatted.post_body,
        firstComment: formatted.first_comment,
        wordCount: formatted.metadata.word_count,
      };
    };

    const settled = await Promise.allSettled(PERSPECTIVE_ROLES.map(draft));

    return settled.map((result, i): PerspectiveResult => {
      if (result.status === 'fulfilled') return result.value;
      const role = PERSPECTIVE_ROLES[i];
      const reason = result.reason;
      const code: PerspectiveErrorCode =
        reason instanceof DraftError
          ? reason.code
          : reason?.isTimeout
            ? 'timeout'
            : 'provider_error';
      const message = String(reason?.message ?? reason).slice(0, 300);
      console.warn(`[agent] Draft failed for ${role} (${code})`);
      return { status: 'failed', role, error: { code, message } };
    });
  }

  /**
   * Ingestion Pipeline Webhook Handler.
   * Ingests GitHub, Linear, or custom signals with HMAC SHA-256 verification and replay protection.
   */
  public async handleWebhookSignal(
    rawBody: string | Buffer,
    headers: Record<string, string | string[] | undefined>,
  ): Promise<{ success: boolean; signal?: MilestoneSignal; error?: string }> {
    if (!this.webhookSecret) {
      return { success: false, error: 'WEBHOOK_SECRET is not set; refusing all signals' };
    }

    const { signal, verification } = SignalParser.verifyAndParse({
      rawBody,
      headers,
      secret: this.webhookSecret,
    });

    if (!verification.isValid || !signal) {
      console.warn(`[agent] Ingestion rejected: ${verification.reason}`);
      return { success: false, error: verification.reason };
    }

    console.log(`[agent] Verified signal received from ${signal.source}: "${signal.title}"`);

    // If signal requires staging approval, post to #elg-staging
    const stagingChannelId = process.env.SLACK_STAGING_CHANNEL_ID || 'elg-staging';
    if (signal.requiresReview) {
      try {
        await this.slackRouter.app.client.chat.postMessage({
          channel: stagingChannelId,
          text: `New Release Signal Pending Review: *${signal.title}* (${signal.source})`,
          blocks: [
            {
              type: 'header',
              text: { type: 'plain_text', text: '🚦 Release Ingestion Curation Gate', emoji: true },
            },
            {
              type: 'section',
              text: {
                type: 'mrkdwn',
                text: `*Title:* ${signal.title}\n*Author:* ${signal.author.name} (${signal.source})\n*Repo:* ${
                  signal.repository || 'N/A'
                }\n\n*Changelog Summary:*\n>>>${signal.changelog.slice(0, 400)}`,
              },
            },
            {
              type: 'actions',
              elements: [
                {
                  type: 'button',
                  text: { type: 'plain_text', text: '✅ Approve for Creator DMs', emoji: true },
                  style: 'primary',
                  action_id: 'approve_signal_staging',
                  value: signal.id,
                },
                {
                  type: 'button',
                  text: { type: 'plain_text', text: '🛑 Keep Internal Only', emoji: true },
                  style: 'danger',
                  action_id: 'reject_signal_staging',
                  value: signal.id,
                },
              ],
            },
          ],
        });
      } catch (err) {
        console.warn(`[agent] Could not dispatch to staging queue #${stagingChannelId}:`, err);
      }
    }

    return { success: true, signal };
  }

  /**
   * Start Agent Channels and Sockets
   */
  public async start(): Promise<void> {
    if (!this.webhookSecret) {
      throw new Error('WEBHOOK_SECRET is required');
    }
    const port = Number(process.env.PORT) || 3000;
    await this.slackRouter.app.start(port);
    console.log(`⚡ elg-kit agent is running on port ${port}`);
  }
}

// Standalone execution entrypoint
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const agent = new ElgAgent();
  agent.start().catch((err) => {
    console.error('Failed to start elg-kit agent:', err);
    process.exit(1);
  });
}
