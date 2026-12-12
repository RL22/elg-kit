/**
 * Sample data only. The product, people and release are fictional, and the drafts
 * are hand-written from the release facts: no model was called.
 * The hype phrases and emojis are planted so the real filter has work to do.
 */
import type { PerspectiveRole } from 'elg-engine';

export const RELEASE = {
  id: 'sample-v2.4',
  product: 'Harbor Queue',
  version: 'v2.4',
  title: 'Retry budgets and dead-letter replay',
  path: '/product/retry-budgets',
  facts: [
    'Each queue can now set a retry budget',
    'Jobs that use up the budget move to a dead-letter queue',
    'Run harbor replay <queue> to send them back',
    'Existing queues are unchanged until you set a budget',
  ],
};

/** Phrases that trace back to the release facts, highlighted in each draft. */
export const FACT_PHRASES = [
  'retry budget',
  'dead-letter queue',
  'harbor replay <queue>',
  'until you set a budget',
  'until you set one',
];

export interface Person {
  role: PerspectiveRole;
  name: string;
  slug: string;
  /** Sample visit count used by "Simulate visits". */
  sampleVisits: number;
}

export const PEOPLE: Person[] = [
  { role: 'builder', name: 'Ada Sample', slug: 'ada-sample', sampleVisits: 4 },
  { role: 'gtm', name: 'Gil Sample', slug: 'gil-sample', sampleVisits: 3 },
  { role: 'talent', name: 'Tam Sample', slug: 'tam-sample', sampleVisits: 2 },
  {
    role: 'visionary',
    name: 'Vee Sample',
    slug: 'vee-sample',
    sampleVisits: 2,
  },
  { role: 'product', name: 'Pat Sample', slug: 'pat-sample', sampleVisits: 3 },
];

export const RAW_DRAFTS: Record<PerspectiveRole, string> = {
  builder: `Tired of one bad job retrying all night? 🚀 Each queue in Harbor Queue can now set a retry budget.

When a job uses up the budget it moves to a dead-letter queue instead of looping. Fix the cause, then run harbor replay <queue> to send those jobs back.

The trade-off we chose: existing queues are unchanged until you set a budget. A surprise default felt worse than one extra line of config.`,
  gtm: `Excited to announce 🎉 Harbor Queue v2.4 is out.

If your customers depend on background jobs, a failing one should not retry forever. You can now give each queue a retry budget. Jobs that use it up wait in a dead-letter queue, and harbor replay <queue> sends them back once the problem is fixed.

Try it on one game-changing queue first. Nothing changes until you set one.`,
  talent: `A release I like for how small it is. 💪

Harbor Queue v2.4 adds a retry budget per queue, a dead-letter queue for jobs that use it up, and harbor replay <queue> to bring them back. It also leaves existing queues alone until you set a budget.

Shipping a change people can adopt at their own pace takes cutting-edge care.`,
  visionary: `Retries are a promise about how much failure a system will absorb quietly.

Harbor Queue v2.4 makes that promise explicit with a revolutionary retry budget on each queue. 🔥 When it is spent, the job stops and waits in a dead-letter queue where a person can see it. harbor replay <queue> is the way back.

Failure you can see is easier to fix than failure that loops.`,
  product: `What changes in your day with Harbor Queue v2.4:

A seamless retry budget setting on each queue. A dead-letter queue that holds the jobs that used it up. One command, harbor replay <queue>, to run them again.

No migration step: your queues behave as before until you set one. The release notes are linked below. https://example.com/harbor-queue/v2.4`,
};
