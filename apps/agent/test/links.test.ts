import { describe, it } from 'node:test';
import assert from 'node:assert';
import { SlackChannelRouter } from '../agent/channels/slack.js';

function setup() {
  const router = new SlackChannelRouter({
    botToken: 'xoxb-' + 'test',
    signingSecret: 'test-signing-secret',
    edgeBaseUrl: 'go.example.com',
    tokenVerificationEnabled: false,
  });
  // Capture registered handlers instead of sending Slack events.
  const handlers: Record<string, (args: any) => Promise<void>> = {};
  const app = router.app as any;
  app.command = (name: string, fn: any) => (handlers[name] = fn);
  app.action = (name: string, fn: any) => (handlers[name] = fn);
  (router as any).registerCommands();
  (router as any).registerInteractions();
  (router as any).resolveMemberSlug = async () => 'sam';

  const posted: any[] = [];
  const replies: any[] = [];
  router.app.client.chat.postMessage = (async (m: any) => void posted.push(m)) as any;
  const run = (name: string, args: object) =>
    handlers[name]({ ack: async () => {}, respond: async (r: any) => replies.push(r), ...args });
  return { run, posted, replies };
}

const POST = 'https://www.linkedin.com/posts/sample';

describe('/showcase', () => {
  it('wraps the destination, not the LinkedIn post, and keeps the release id', async () => {
    const { run, posted, replies } = setup();
    await run('/showcase', {
      command: { user_id: 'U1', text: `${POST} https://example.com/v2 release=gh_42 nice one` },
    });
    const button = posted[0].blocks.find((b: any) => b.type === 'actions').elements[0];
    await run('get_attributed_link', { body: { user: { id: 'U2' }, actions: [button] } });
    const text = JSON.stringify(replies.at(-1));
    assert.ok(text.includes('/e/sam?url=https%3A%2F%2Fexample.com%2Fv2&rid=gh_42'));
    assert.ok(!text.includes('linkedin.com%2Fposts'));
  });

  it('refuses a missing or social destination', async () => {
    const { run, posted, replies } = setup();
    const dotted = POST.replace('linkedin.com', 'linkedin.com.');
    for (const text of [POST, `${POST} ${POST}`, `${POST} ${dotted}`]) {
      await run('/showcase', { command: { user_id: 'U1', text } });
    }
    assert.strictEqual(posted.length, 0);
    assert.strictEqual(replies.length, 3);
  });
});
