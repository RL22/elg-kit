import type { App } from '@slack/bolt';

export function registerAmaHandler(app: App): void {
  app.command('/ama', async ({ ack, respond }) => {
    await ack();
    await respond({
      response_type: 'ephemeral',
      text: '`/ama` is not implemented yet: answers are not collected from threads yet.'
    });
  });
}
