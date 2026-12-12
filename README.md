# elg-kit

Early-stage building blocks for turning shipped work into role-specific social post drafts that a person reviews and publishes.

**Status: not a working product.** The pieces below are tested separately, but the loop from release to reviewed draft to click report is **not connected**. Nothing here posts to LinkedIn or X.

## What works

| Piece | State |
| --- | --- |
| [`packages/elg-engine`](packages/elg-engine) | Builds prompts for five perspectives (builder, GTM, talent, visionary, product), filters hype words and emojis, moves links to a first comment, maps job titles to a perspective, calls a model API. Tested with mocked requests. |
| [`apps/agent`](apps/agent) draft generation | `ElgAgent.generatePerspectives` drafts the five roles in parallel. Each role returns a draft or a typed error; there is no substitute copy. Library method only: no command calls it. |
| [`apps/agent`](apps/agent) Slack app | `/link`, `/showcase`, `/elg`, `/harvest` and 💡/📌 reactions. Tested with a mocked Slack client, **not verified in a real workspace**. `/harvest` picks only from your own comments in a thread and cleans up the quote; it generates no text. |
| [`packages/edge-redirect`](packages/edge-redirect) | Cloudflare Worker: domain allowlist, UTM parameters, click ID, basic bot filter, writes to Analytics Engine. Unit tested. |
| [`extensions`](extensions) | Standalone helpers, including a regex secret scanner. Not connected to the app. |
| [`packages/create-elg-kit`](packages/create-elg-kit) | Setup wizard, run from a clone. Not published to npm. |

## Planned, not built

- Receiving webhooks: signature verification and parsing exist, but no HTTP route calls them
- Approve/reject buttons on staging and peer-review messages (displayed, but they have no handlers)
- Model drafting from a Slack command; `/angles`
- Running the secret scanner before publishing or before a model call
- Click reports, weekly recaps (not scheduled), per-post attribution
- A local demo without Slack

## Run it

Needs Node.js 22 or newer and Corepack. `corepack enable` puts `pnpm` on your PATH; the build tool needs it there.

```bash
git clone https://github.com/RL22/elg-kit.git
cd elg-kit
corepack enable
pnpm install
pnpm build
pnpm test
```

These need no credentials. To start the Slack app:

```bash
cp .env.example .env   # then fill in the values
pnpm dev
```

It refuses to start without `SLACK_BOT_TOKEN`, `WEBHOOK_SECRET`, and either `SLACK_APP_TOKEN` or `SLACK_SIGNING_SECRET`. Import `slack-manifest.json` in the Slack app dashboard, replacing `${APP_DOMAIN}`. For Socket Mode, also enable it in the app settings.

## Data and security limits

- With a model key, drafting sends milestone text and any writing samples to that provider.
- Release text is tagged as untrusted in prompts. This lowers prompt-injection risk; it does not remove it. Review every draft.
- Webhook replay protection is weak: the delivery ID is not signed and the cache is in memory.
- The secret scanner is not in the app path and covers only its listed patterns.
- Writing samples are kept in Vercel KV if configured, otherwise in memory. KV errors fall back to memory.
- `AI_PROVIDER` accepts `openrouter`, `anthropic`, `openai`, `groq`, `deepseek` or `ollama`. Only request formats are tested, against mocks; no provider has been verified live. `openrouter` and `anthropic` have a default model; the others require `AI_MODEL_ID`, and `.env.example` sets an OpenRouter name, so change it. Automatic model fallback applies to OpenRouter only.

See [SECURITY.md](SECURITY.md) and [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[Apache-2.0](LICENSE). See [NOTICE](NOTICE).
