import type { App } from '@slack/bolt';

export function registerReboundHandler(app: App): void {
  app.command('/rebound', async ({ ack, respond }) => {
    await ack();
    await respond({
      response_type: 'ephemeral',
      text: '`/rebound` is not implemented yet: no production metrics source is connected.'
    });
  });
}
