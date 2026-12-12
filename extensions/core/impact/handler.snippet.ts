import type { App } from '@slack/bolt';

export function registerImpactHandler(app: App): void {
  app.command('/impact', async ({ ack, respond }) => {
    await ack();
    await respond({
      response_type: 'ephemeral',
      text: '`/impact` is not implemented yet: no click store is connected, so there are no numbers to report.'
    });
  });
}
