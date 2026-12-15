# elg-kit

[![elg-kit landing page](docs/assets/readme-banner.png)](https://rl22.github.io/elg-kit/)

**Live landing page:** https://rl22.github.io/elg-kit/

Early-stage building blocks for turning shipped work into role-specific social post drafts that a person reviews and publishes.

**Status: not a working product.** A local demo shows the loop from release to reviewed draft to tracked link to sample CRM report on **sample data**. Real releases, model drafting, review and reporting are **not connected** to each other. Nothing here posts to LinkedIn or X.

## Demo

Needs Node.js 22 or newer and Corepack. No key, login or Slack.

```bash
git clone https://github.com/RL22/elg-kit.git
cd elg-kit
corepack enable
pnpm install
pnpm demo          # http://127.0.0.1:4173  (PORT=5000 pnpm demo to change it)
```

1. **Fan out** a fictional release into five role drafts.
2. Open a draft, see what the filter removed, edit it and **approve**. The text is approved exactly as you wrote it; anything the filter would remove is listed as a warning. A tracked link appears in a suggested first comment. You copy it; nothing is posted.
3. **Simulate visits.** One link-preview bot request per post is redirected but not counted.
4. **Open link as a visitor** and send the sample demo-request form. It creates a contact and an opportunity, and the report lists opportunities by post and person.

| Real code | Sample |
|---|---|
| Engine filter and comment formatting, redirect Worker `fetch` handler (run inside Node, not on Cloudflare), bot check, link ids | Product, people, release, hand-written draft text, visits, form entries |

Draft text is fixture text: **no model is called**. The CRM is a small [adapter interface](apps/demo/src/crm.ts) with an in-memory implementation only; there is no connector to any real CRM. State is lost on restart. **A click is not revenue**, and an opportunity here is only a submitted sample form.

## What works

| Piece | State |
| --- | --- |
| [`packages/elg-engine`](packages/elg-engine) | Builds prompts for five perspectives (builder, GTM, talent, visionary, product), filters hype words and emojis, moves links to a first comment, maps job titles to a perspective, calls a model API. Tested with mocked requests. |
| [`apps/agent`](apps/agent) draft generation | `ElgAgent.generatePerspectives` drafts the five roles in parallel. Each role returns a draft or a typed error; there is no substitute copy. Library method only: no command calls it. |
| [`apps/agent`](apps/agent) Slack app | `/link`, `/showcase`, `/elg`, `/harvest` and 💡/📌 reactions. Tested with a mocked Slack client, **not verified in a real workspace**. `/harvest` picks only from your own comments in a thread and cleans up the quote; it generates no text. |
| [`packages/edge-redirect`](packages/edge-redirect) | Cloudflare Worker: domain allowlist, UTM parameters, click ID, release and post ids, basic bot filter, writes to Analytics Engine. Unit tested. |
| [`extensions`](extensions) | Standalone helpers, including a regex secret scanner. Not connected to the app. |
| [`apps/demo`](apps/demo) | The local demo above. Tested end to end over HTTP on sample data; one UI test drives headless Chrome and is skipped if Chrome is not found (`CHROME_PATH`). |
| [`packages/create-elg-kit`](packages/create-elg-kit) | Setup wizard, run from a clone. Not published to npm. |

## Planned, not built

- Receiving webhooks: signature verification and parsing exist, but no HTTP route calls them
- Approve/reject buttons on staging and peer-review messages (displayed, but they have no handlers)
- Model drafting from a Slack command; `/angles`
- Running the secret scanner before publishing or before a model call
- Click reports outside the demo (the Worker records ids, but nothing reads Analytics Engine back)
- Weekly recaps (not scheduled)
- A real CRM connector, persistence, and attribution beyond the single link a form was reached from

## Tracked links

`https://<redirect-host>/e/<member>?url=<destination>&rid=<release>&pid=<post>`

The destination receives `utm_campaign` (member), `elg_cid` (click), and `elg_rid` and `elg_pid` when the link has them. In Slack, `/link <url> release=<id>` adds a release id, and `/showcase <post-url> <destination-url>` makes teammate links wrap the destination, not the social post. Slack links carry no post id.

## Build and test

The static marketing page is in `apps/marketing` and requires Node.js 22.23.4 or newer.
After installing the workspace, run
`pnpm --filter @elg-kit/marketing dev` and open `http://localhost:4321/elg-kit/`.
The [public landing page](https://rl22.github.io/elg-kit/) deploys through GitHub
Actions from `main`. Build its static files with `pnpm --filter @elg-kit/marketing build`;
the output is `apps/marketing/dist`. The interactive demo runs separately via `pnpm demo`.

`corepack enable` puts `pnpm` on your PATH; the build tool needs it there.

```bash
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

- The filter deletes phrases without rewriting, so a removal can leave a broken sentence. Review every draft.
- Link ids are plain URL parameters that anyone can edit. The demo credits an opportunity only from a click it recorded; with a real CRM you would need the same check.
- With a model key, drafting sends milestone text and any writing samples to that provider.
- Release text is tagged as untrusted in prompts. This lowers prompt-injection risk; it does not remove it. Review every draft.
- Webhook replay protection is weak: the delivery ID is not signed and the cache is in memory.
- The secret scanner is not in the app path and covers only its listed patterns.
- Writing samples are kept in Vercel KV if configured, otherwise in memory. KV errors fall back to memory.
- `AI_PROVIDER` accepts `openrouter`, `anthropic`, `openai`, `groq`, `deepseek` or `ollama`. Only request formats are tested, against mocks; no provider has been verified live. `openrouter` and `anthropic` have a default model; the others require `AI_MODEL_ID`, and `.env.example` sets an OpenRouter name, so change it. Automatic model fallback applies to OpenRouter only.

See [SECURITY.md](SECURITY.md) and [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[Apache-2.0](LICENSE). See [NOTICE](NOTICE).
