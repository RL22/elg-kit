import { WebClient } from '@slack/web-api';
import { VoiceProfiler } from '../tools/voice-profiler.js';

export interface MemberImpactMetrics {
  userId: string;
  memberSlug: string;
  clicks: number;
  topDestination?: string;
}

export interface TeamAggregateImpact {
  totalReads: number;
  totalPosts: number;
  milestoneAchieved?: string;
}

/**
 * Cloudflare Analytics Engine Query Service.
 * Queries logged redirect clicks for utm_campaign=:member.
 * Untested against a live dataset. Returns null when there is no real data.
 */
export class AnalyticsEngineClient {
  private accountId: string;
  private apiToken: string;
  private dataset: string;

  constructor() {
    this.accountId = process.env.CLOUDFLARE_ACCOUNT_ID || '';
    this.apiToken = process.env.CLOUDFLARE_API_TOKEN || '';
    this.dataset = process.env.CLOUDFLARE_DATASET || 'elg_clicks';
  }

  /**
   * Fetches click counts for a member over the last 7 days, or null if unavailable.
   */
  async getMemberWeeklyMetrics(memberSlug: string): Promise<MemberImpactMetrics | null> {
    if (!this.accountId || !this.apiToken) return null;
    try {
      const query = `
        SELECT
          blob1 AS member_slug,
          count() AS total_clicks,
          topK(1)(blob2) AS top_destination
        FROM ${this.dataset}
        WHERE timestamp >= NOW() - INTERVAL '7' DAY
          AND blob1 = '${memberSlug.replace(/[^a-zA-Z0-9_.-]/g, '')}'
        GROUP BY member_slug
      `;

      const response = await fetch(
        `https://api.cloudflare.com/client/v4/accounts/${this.accountId}/analytics_engine/sql`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${this.apiToken}` },
          body: query,
        },
      );
      if (!response.ok) return null;

      const row = ((await response.json()) as any).data?.[0];
      if (!row) return null;
      return {
        userId: memberSlug,
        memberSlug,
        clicks: Number(row.total_clicks || 0),
        topDestination: row.top_destination?.[0],
      };
    } catch (err) {
      console.warn(`[analytics-engine] Failed to query Cloudflare for ${memberSlug}:`, err);
      return null;
    }
  }

  /**
   * Team-wide totals are not implemented.
   */
  async getTeamAggregateWeekly(): Promise<TeamAggregateImpact | null> {
    return null;
  }
}

/**
 * Scheduled Friday 1:1 Impact Recap Job.
 * Cron expression: 0 16 * * 5 (Every Friday at 16:00 / 4:00 PM)
 */
export class WeeklyImpactScheduler {
  private slack: any;
  private analytics: AnalyticsEngineClient;

  constructor(slackClient?: any) {
    this.slack = slackClient || new WebClient(process.env.SLACK_BOT_TOKEN);
    this.analytics = new AnalyticsEngineClient();
  }

  /**
   * Main execution triggered on Friday afternoon.
   */
  async runWeeklyImpactRecaps(): Promise<{
    sentRecapsCount: number;
    teamMilestoneCelebrated: boolean;
  }> {
    console.log('[weekly-impact] Starting Friday 1:1 employee impact recap dispatch...');

    const memberIds = await VoiceProfiler.getAllActiveMemberIds();
    let sentCount = 0;

    for (const userId of memberIds) {
      try {
        const isSnoozed = await VoiceProfiler.isMemberSnoozedOrOptedOut(userId);
        if (isSnoozed) {
          console.log(`[weekly-impact] Skipping snoozed/opted-out member ${userId}`);
          continue;
        }

        const profile = await VoiceProfiler.getVoiceProfile(userId);
        const memberSlug = profile?.handle || userId;
        const metrics = await this.analytics.getMemberWeeklyMetrics(memberSlug);

        if (!metrics || metrics.clicks === 0) {
          // Do not send zero-activity guilt pings
          continue;
        }

        await this.sendPrivateRecapDM(userId, profile?.handle || 'teammate', metrics);
        sentCount++;
      } catch (err) {
        console.error(`[weekly-impact] Error sending recap to user ${userId}:`, err);
      }
    }

    // Check collective team milestone
    let celebrated = false;
    const teamAggregate = await this.analytics.getTeamAggregateWeekly();
    if (teamAggregate && teamAggregate.totalReads >= 1000) {
      await this.celebrateTeamMilestone(teamAggregate);
      celebrated = true;
    }

    console.log(
      `[weekly-impact] Finished. Sent ${sentCount} private recaps. Team milestone celebrated: ${celebrated}`,
    );
    return { sentRecapsCount: sentCount, teamMilestoneCelebrated: celebrated };
  }

  /**
   * Dispatches the private 1:1 impact DM to the employee.
   * Completely private, zero vanity, zero stack-ranked leaderboards.
   */
  private async sendPrivateRecapDM(
    userId: string,
    handle: string,
    metrics: MemberImpactMetrics,
  ): Promise<void> {
    const blocks: any[] = [
      {
        type: 'header',
        text: { type: 'plain_text', text: '📊 Your Weekly Link Clicks', emoji: true },
      },
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `Hey <@${userId}>! Your links got *${metrics.clicks}* clicks in the past 7 days (a basic User-Agent bot filter is applied; clicks are not reads).${
            metrics.topDestination ? `\nTop destination: ${metrics.topDestination}` : ''
          }`,
        },
      },
      {
        type: 'actions',
        elements: [
          {
            type: 'button',
            text: { type: 'plain_text', text: 'Snooze Recaps (2 Weeks)', emoji: true },
            value: 'snooze_14',
            action_id: 'action_snooze_recaps',
          },
        ],
      },
    ];

    await this.slack.chat.postMessage({
      channel: userId,
      text: `Your weekly recap: ${metrics.clicks} link clicks.`,
      blocks,
    });
  }

  /**
   * Broadcasts a collective team milestone celebration to #shipped.
   * Replaces zero-sum, stack-ranked employee leaderboards.
   */
  async celebrateTeamMilestone(aggregate: TeamAggregateImpact): Promise<void> {
    const shippedChannelId = process.env.SLACK_SHIPPED_CHANNEL_ID || 'shipped';

    const blocks: any[] = [
      {
        type: 'header',
        text: {
          type: 'plain_text',
          text: '🥂 Collective Milestone Celebration!',
          emoji: true,
        },
      },
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `This week's team total: *${aggregate.totalReads.toLocaleString()} link clicks* across *${aggregate.totalPosts} posts*.`,
        },
      },
      {
        type: 'context',
        elements: [
          {
            type: 'mrkdwn',
            text: 'Want to share your recent shipment? Click `[ Request Peer Review ]` or type `/showcase` once your post is live.',
          },
        ],
      },
    ];

    try {
      await this.slack.chat.postMessage({
        channel: shippedChannelId,
        text: `Team total: ${aggregate.totalReads} link clicks this week.`,
        blocks,
      });
    } catch (err) {
      console.warn(`[weekly-impact] Could not post to #${shippedChannelId}:`, err);
    }
  }
}
