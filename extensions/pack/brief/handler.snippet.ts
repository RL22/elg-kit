import type { App } from '@slack/bolt';

export function registerBriefHandler(app: App): void {
  app.command('/brief', async ({ ack, respond }) => {
    await ack();
    await respond({
      response_type: 'ephemeral',
      text: '`/brief` is not implemented yet: no milestone or KPI source is connected.'
    });
  });
}
