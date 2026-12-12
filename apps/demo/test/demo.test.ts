import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert';
import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { startDemo } from '../src/server.js';

let server: Server;
let base: string;

const post = async (path: string, body: object = {}, headers: Record<string, string> = {}) => {
  const res = await fetch(base + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
};
const state = async () => (await (await fetch(base + '/api/state')).json()) as any;
const approve = async (role: string) =>
  (await post('/api/approve', { role, text: (await state()).posts[0].draft })).body;

describe('local demo', () => {
  before(async () => ({ server, base } = await startDemo(0)));
  after(() => server.close());
  beforeEach(() => post('/api/reset'));

  it('has five filtered, link-free drafts and no link before approval', async () => {
    const { posts } = await state();
    assert.strictEqual(posts.length, 5);
    for (const p of posts) {
      assert.strictEqual(p.approved, null);
      assert.doesNotMatch(p.draft, /https?:|🚀|🎉|🔥|💪|game-changer|seamless|revolutionary/i);
      assert.ok(p.removed.length, p.role);
    }
  });

  it('runs approve, visit, demo request and report with ids from the link', async () => {
    const { link } = await approve('builder');
    const visit = await fetch(link, {
      redirect: 'manual',
      headers: { 'user-agent': 'Mozilla/5.0' },
    });
    const to = new URL(visit.headers.get('location')!);
    assert.strictEqual(to.searchParams.get('elg_rid'), 'sample-v2.4');
    assert.strictEqual(to.searchParams.get('elg_pid'), 'sample-v2.4.builder');

    const lead = { name: 'Sample Lead', email: 'lead@example.com' };
    const clickId = to.searchParams.get('elg_cid');
    await post('/api/demo-request', { ...lead, clickId });
    await post('/api/demo-request', { ...lead, clickId });

    const { report, contacts } = await state();
    assert.strictEqual(contacts.length, 1);
    assert.deepStrictEqual(
      report.map((r: any) => [r.person, r.postId, r.visits, r.opportunities]),
      [['Ada Sample', 'sample-v2.4.builder', 1, 1]],
    );
  });

  it('does not count a bot, and does not trust ids the form claims', async () => {
    await approve('gtm');
    const events = (await post('/api/visits')).body;
    assert.strictEqual(events.filter((e: any) => e.bot && !e.counted).length, 1);
    assert.strictEqual(events.filter((e: any) => e.counted).length, 3);
    assert.strictEqual((await state()).report[0].visits, 3);

    const { body } = await post('/api/demo-request', {
      name: 'Sample Lead',
      email: 'other@example.com',
      clickId: 'made-up',
      postId: 'sample-v2.4.gtm',
    });
    assert.strictEqual(body.opportunity.source, null);
    const rows = (await state()).report;
    assert.strictEqual(rows.find((r: any) => r.role === 'gtm').opportunities, 0);
    assert.strictEqual(rows.find((r: any) => r.postId === null).opportunities, 1);
  });

  it('approves edited text exactly as written and lists filter hits', async () => {
    const text = 'Tired of pages at night? We will not disrupt your on-call. 🚀';
    const { body } = await post('/api/approve', { role: 'builder', text });
    assert.strictEqual(body.post_body, text);
    assert.ok(body.warnings.includes('disrupt'));
    assert.strictEqual((await state()).posts[0].approved.body, text);
  });

  it('keeps sample drafts from ending on a dangling label', async () => {
    for (const p of (await state()).posts) assert.match(p.draft, /[.?!]$/, p.role);
  });

  it('credits a row only when post and member both match, and drops nothing', async () => {
    const ada = (await approve('builder')).link as string;
    const gil = (await post('/api/approve', { role: 'gtm', text: 'Second post.' })).body.link;
    const submit = async (link: string, email: string) => {
      const res = await fetch(link, { redirect: 'manual', headers: { 'user-agent': 'Mozilla' } });
      const clickId = new URL(res.headers.get('location')!).searchParams.get('elg_cid');
      await post('/api/demo-request', { name: 'Sample Lead', email, clickId });
    };
    await submit(gil, 'one@example.com');
    await submit(ada.replace('pid=sample-v2.4.builder', 'pid=sample-v2.4.gtm'), 'two@example.com');
    await submit(ada.replace('/e/ada-sample', '/e/mallory'), 'three@example.com');

    const rows = (await state()).report.map((r: any) => [r.person, r.visits, r.opportunities]);
    assert.deepStrictEqual(rows, [
      ['Not attributed', 0, 2],
      ['Gil Sample', 1, 1],
      ['Ada Sample', 0, 0],
    ]);
  });

  it('listens on loopback only and sends a content security policy', async () => {
    assert.strictEqual((server.address() as AddressInfo).address, '127.0.0.1');
    const res = await fetch(base + '/');
    assert.match(res.headers.get('content-security-policy')!, /default-src 'self'/);
  });

  it('refuses other hosts and cross-site writes, and redirects localhost', async () => {
    const { port } = server.address() as AddressInfo;
    const withHost = (host: string) =>
      new Promise<[number, string | undefined]>((resolve, reject) => {
        request({ host: '127.0.0.1', port, path: '/api/state', headers: { host } }, (res) => {
          res.resume();
          resolve([res.statusCode!, res.headers.location]);
        })
          .on('error', reject)
          .end();
      });
    assert.strictEqual((await withHost('attacker.example'))[0], 403);
    assert.deepStrictEqual(await withHost(`localhost:${port}`), [302, base + '/api/state']);

    const crossSite = await post('/api/reset', {}, { origin: 'https://attacker.example' });
    assert.strictEqual(crossSite.status, 403);
    const plain = await post('/api/reset', {}, { 'content-type': 'text/plain' });
    assert.strictEqual(plain.status, 403);
  });
});
