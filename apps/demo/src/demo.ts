/**
 * Demo state. Drafts go through the real engine filter and formatter, and visits go
 * through the real redirect Worker's fetch handler. Nothing is stored on disk.
 */
import worker, { type Env } from '@elg-kit/edge-redirect';
import {
  buildPostId,
  countWords,
  formatPerspectivePost,
  PERSPECTIVE_ROLES,
  type PerspectiveOutput,
  type PerspectiveRole,
} from 'elg-engine';
import { InMemoryCrm, type Attribution, type CrmAdapter } from './crm.js';
import { FACT_PHRASES, PEOPLE, RAW_DRAFTS, RELEASE } from './fixtures.js';

const BROWSER_UA = 'Mozilla/5.0 (sample visitor) AppleWebKit/537.36 Chrome/128.0 Safari/537.36';
export const BOT_UA = 'LinkedInBot/1.0 (sample link preview)';

export interface ReportRow {
  releaseId: string | null;
  postId: string | null;
  person: string;
  role: PerspectiveRole | null;
  visits: number;
  opportunities: number;
}

/** What the engine filter would remove from this text. */
function flagged(text: string, { metadata }: PerspectiveOutput): string[] {
  return [
    ...metadata.rhetorical_questions_removed,
    ...metadata.detected_buzzwords_removed,
    ...(text.match(/[\u{1F680}\u{1F525}\u{1F389}\u{1F4AA}]/gu) ?? []),
    ...metadata.links_extracted,
  ];
}

type Approved = PerspectiveOutput & { link: string; warnings: string[] };

export class Demo {
  private approved = new Map<PerspectiveRole, Approved>();
  /** Counted clicks, keyed by click id. Filled only by the Worker's analytics binding. */
  private clicks = new Map<string, Attribution>();
  private botRequests = 0;

  constructor(
    private baseUrl: string,
    private crm: CrmAdapter = new InMemoryCrm(),
  ) {}

  private format(role: PerspectiveRole, text: string) {
    const person = PEOPLE.find((p) => p.role === role)!;
    return formatPerspectivePost(text, {
      role,
      memberSlug: person.slug,
      targetUrl: this.baseUrl + RELEASE.path,
      redirectHost: this.baseUrl,
      releaseId: RELEASE.id,
    });
  }

  /** Approves the text exactly as written. Filter hits are returned as warnings. */
  approve(role: string, text: string) {
    if (!PERSPECTIVE_ROLES.includes(role as PerspectiveRole)) throw new Error('Unknown role');
    const body = text.trim();
    if (!body) throw new Error('Nothing to approve');
    const post = this.format(role as PerspectiveRole, body);
    const approved: Approved = {
      ...post,
      post_body: body,
      metadata: { ...post.metadata, word_count: countWords(body), character_count: body.length },
      link: post.first_comment.slice(post.first_comment.indexOf(this.baseUrl)),
      warnings: flagged(body, post),
    };
    this.approved.set(post.role, approved);
    return approved;
  }

  /** Sends one request through the redirect Worker. Returns where it points. */
  async visit(url: string, userAgent: string) {
    const pending: Promise<unknown>[] = [];
    let counted = false;
    const env: Env = {
      ALLOWED_DOMAINS: new URL(this.baseUrl).hostname,
      DEFAULT_DESTINATION: this.baseUrl + RELEASE.path,
      ANALYTICS: {
        writeDataPoint: (point) => {
          const [member, , clickId, , , , releaseId, postId] = (point?.blobs ?? []) as string[];
          counted = true;
          this.clicks.set(clickId, { member, clickId, releaseId, postId });
        },
      },
    };
    const response = await worker.fetch(
      new Request(url, { headers: { 'user-agent': userAgent } }),
      env,
      { waitUntil: (p) => void pending.push(p), passThroughOnException() {} },
    );
    await Promise.all(pending);
    if (!counted && response.status === 302) this.botRequests++;
    return {
      status: response.status,
      location: response.headers.get('location'),
      counted,
    };
  }

  /** Sample traffic for every approved post, plus one link-preview bot each. */
  async simulateVisits() {
    const events: { role: PerspectiveRole; bot: boolean; counted: boolean }[] = [];
    for (const person of PEOPLE) {
      const post = this.approved.get(person.role);
      if (!post) continue;
      for (let i = 0; i <= person.sampleVisits; i++) {
        const bot = i === 1;
        const { counted } = await this.visit(post.link, bot ? BOT_UA : BROWSER_UA);
        events.push({ role: person.role, bot, counted });
      }
    }
    return events;
  }

  /** Attribution comes from the recorded click, never from ids the form claims. */
  async requestDemo(input: { name?: unknown; email?: unknown; clickId?: unknown }) {
    const name = String(input.name ?? '').trim();
    const email = String(input.email ?? '').trim();
    if (
      !name ||
      name.length > 100 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      email.length > 200
    ) {
      throw new Error('Enter a name and an email address');
    }
    const source = this.clicks.get(String(input.clickId ?? '')) ?? null;
    const contact = await this.crm.upsertContact({ name, email });
    const opportunity = await this.crm.createOpportunity({
      contactId: contact.id,
      source,
    });
    return { contact, opportunity };
  }

  async report(): Promise<ReportRow[]> {
    const opportunities = await this.crm.listOpportunities();
    const people = PEOPLE.filter((p) => this.approved.has(p.role));
    // A click or opportunity belongs to a row only if both post and member match.
    const isFrom = (p: (typeof PEOPLE)[number], s: Attribution | null) =>
      s?.postId === buildPostId(RELEASE.id, p.role) && s?.member === p.slug;
    const rows: ReportRow[] = people.map((p) => ({
      releaseId: RELEASE.id,
      postId: buildPostId(RELEASE.id, p.role)!,
      person: p.name,
      role: p.role,
      visits: [...this.clicks.values()].filter((c) => isFrom(p, c)).length,
      opportunities: opportunities.filter((o) => isFrom(p, o.source)).length,
    }));
    const other = opportunities.filter((o) => !people.some((p) => isFrom(p, o.source))).length;
    if (other) {
      rows.push({
        releaseId: null,
        postId: null,
        person: 'Not attributed',
        role: null,
        visits: 0,
        opportunities: other,
      });
    }
    return rows.sort((a, b) => b.opportunities - a.opportunities);
  }

  async state() {
    return {
      release: RELEASE,
      factPhrases: FACT_PHRASES,
      posts: PEOPLE.map((person) => {
        const raw = RAW_DRAFTS[person.role];
        const draft = this.format(person.role, raw);
        const approved = this.approved.get(person.role);
        return {
          role: person.role,
          person: person.name,
          raw,
          draft: draft.post_body,
          removed: flagged(raw, draft),
          approved: approved
            ? {
                body: approved.post_body,
                comment: approved.first_comment,
                link: approved.link,
                words: approved.metadata.word_count,
                warnings: approved.warnings,
              }
            : null,
        };
      }),
      botRequests: this.botRequests,
      report: await this.report(),
      contacts: await this.crm.listContacts(),
    };
  }
}
