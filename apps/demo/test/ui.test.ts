/** Drives the pages in headless Chrome over the DevTools protocol. Skipped without Chrome. */
import { describe, it } from 'node:test';
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startDemo } from '../src/server.js';

const CHROME = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => p && existsSync(p));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until<T>(read: () => Promise<T>, label: string): Promise<T> {
  for (let i = 0; i < 150; i++) {
    const value = await read().catch(() => undefined);
    if (value) return value;
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function openPage(executable: string) {
  const profile = await mkdtemp(path.join(tmpdir(), 'elg-ui-'));
  const chrome = spawn(
    executable,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      ...(process.env.CI ? ['--no-sandbox'] : []),
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  const exited = new Promise((r) => chrome.once('exit', r));
  const port = await until(
    async () => (await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0],
    'Chrome',
  );
  const target = await until(async () => {
    const list: any = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    return list.find((t: any) => t.type === 'page');
  }, 'a page');
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (socket.onopen = r));

  const waiting = new Map<number, (message: any) => void>();
  socket.onmessage = (event) => {
    const message = JSON.parse(String(event.data));
    waiting.get(message.id)?.(message);
  };
  let id = 0;
  const send = (method: string, params: object = {}) =>
    new Promise<any>((resolve) => {
      waiting.set(++id, (m) => resolve(m.result));
      socket.send(JSON.stringify({ id, method, params }));
    });
  const js = async (expression: string) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result.value;
  };
  const close = async () => {
    socket.close();
    chrome.kill();
    await exited;
    await rm(profile, { recursive: true, force: true, maxRetries: 5 });
  };
  return { send, js, close };
}

describe('demo UI', { skip: CHROME ? false : 'Chrome not found (set CHROME_PATH)' }, () => {
  it('approves, keeps counts right through focus and resize, and credits the form', async () => {
    const { server, base } = await startDemo(0);
    const { send, js, close } = await openPage(CHROME!);
    const size = (width: number) =>
      send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 800,
        deviceScaleFactor: 1,
        mobile: false,
      });
    const click = (selector: string) =>
      js(`document.querySelector(${JSON.stringify(selector)}).click()`);
    const text = (selector: string) =>
      js(`document.querySelector(${JSON.stringify(selector)}).textContent`);
    const type = (value: string) =>
      js(`{ const box = document.querySelector('#body'); box.value = ${JSON.stringify(value)};
        box.dispatchEvent(new Event('input')); }`);
    const card = (role: string) => `#cards li[data-role=${role}] button`;
    try {
      await size(1280);
      await send('Page.navigate', { url: base });
      await until(() => js(`document.querySelectorAll('#cards li').length === 5`), 'cards');
      await click('#fan');

      // Unapproved edits survive opening another card.
      await click(card('builder'));
      await type('My own words.');
      await click(card('gtm'));
      await click(card('builder'));
      assert.strictEqual(await js(`document.querySelector('#body').value`), 'My own words.');

      await click('#approve');
      await until(() => js(`!document.querySelector('#result').hidden`), 'approval');
      await type('Changed again.');
      assert.strictEqual(await js(`document.querySelector('#dirty').hidden`), false);
      const link: string = await js(`document.querySelector('#open').href`);
      assert.ok(link.startsWith(base + '/e/ada-sample'));

      await click('#simulate');
      await until(() => js(`document.querySelectorAll('#threads circle').length`), 'dots');
      await size(1100);
      await js(`dispatchEvent(new Event('focus'))`);
      await click(card('gtm'));
      await sleep(100);
      assert.ok(await js(`document.querySelectorAll('#threads circle').length`), 'dots remain');
      assert.strictEqual(await js(`document.querySelector('#simulate').disabled`), true);
      await until(async () => (await text('#status')).includes('counted'), 'visits');
      assert.match(await text(card('builder') + ' .state'), /sample visits: 4\b/);
      assert.match(await text('#report tbody tr'), /builder40$/);

      await send('Page.navigate', { url: link });
      await until(() => js(`document.querySelector('#ids dd') !== null`), 'request page');
      await click('button[type=submit]');
      await until(async () => (await text('#status')).includes('ada-sample'), 'attribution');
      await send('Page.navigate', { url: base });
      await until(async () => (await text('#report tbody tr')).endsWith('builder51'), 'report');
    } finally {
      await close();
      server.close();
    }
  });
});
