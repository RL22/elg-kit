# `@elg-kit/edge-redirect`

> Cloudflare Edge Redirect Worker for `elg-kit` (Employee-Led Growth).

Provides edge redirects for employee-shared links (`go.example.com/e/:member?url=<destination_url>`) with strict domain allowlists, bot crawler filtering, automatic UTM attribution, and asynchronous telemetry logging to Cloudflare Analytics Engine.

---

## Features

- **Route Handling:** Handles `/e/:member?url=<destination_url>` with fallback to default root domain when `url` is omitted.
- **Strict Destination Allowlist:** Rejects open redirect attacks, or off-domain links with HTTP 400 Bad Request. Supports exact domains and subdomains (e.g. `docs.example.com`).
- **Bot & Unfurler Filtering:** Fast User-Agent detection for Slackbot, Twitterbot, LinkedInBot, Googlebot, Bingbot, Discordbot, Facebook external hit, etc. Redirects immediately without inflating click counters or generating click IDs.
- **Automatic UTM Tracking:** For human visitors, automatically appends:
  - `utm_source=linkedin`
  - `utm_medium=elg`
  - `utm_campaign=:member`
  - `elg_cid=<uuid-v4>` (unique click identifier)
  - `elg_rid`, `elg_pid` and `utm_content`, when the link has `&rid=<release>&pid=<post>` (URL-safe characters, at most 64; also recorded in the click data point)
- **Asynchronous Telemetry:** Emits click data points asynchronously via `ctx.waitUntil(env.ANALYTICS.writeDataPoint(...))` to Cloudflare Analytics Engine without delaying the HTTP 302 response.

---

## Configuration

Configured via `wrangler.toml` or Cloudflare dashboard variables:

| Variable | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `ALLOWED_DOMAINS` | `string` | `"example.com"` | Comma-separated list of allowed destination domains. Subdomains are automatically permitted. |
| `DEFAULT_DESTINATION` | `string` | `"https://example.com"` | Fallback destination URL when `?url=` parameter is omitted. |
| `ANALYTICS` | `dataset` | `ELG_CLICKS` | Cloudflare Analytics Engine dataset binding for click tracking. |

---

## Scripts

Run `corepack enable` first, then from this directory:

- `pnpm test`: Runs Vitest test suite.
- `pnpm typecheck`: Runs TypeScript compiler check (`tsc --noEmit`).
- `pnpm run deploy`: Deploys worker via Wrangler.

## Limits

- `utm_source` is always `linkedin`.
- Bot filtering is a basic User-Agent match; `curl`, empty User-Agents and many scrapers count as visitors.
- Anyone can create a link for any member slug; destinations are limited by the allowlist only.
- Click data points include member slug, destination, user agent, referrer and country. No retention policy is defined here.
