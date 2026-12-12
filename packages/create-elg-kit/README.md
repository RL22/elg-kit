# `create-elg-kit`

> Interactive CLI setup wizard for **elg-kit** (Employee-Led Growth rails).

Generates a starter `.env` and `slack-manifest.json`. This package is **not published to npm**; run it from a clone of the repository.

---

## Quickstart

From the repository root:

```bash
node packages/create-elg-kit/bin/index.js
```

---

## Interactive Wizard Steps

1. **Company / Organization Name**: Customizes manifest branding and edge URL defaults.
2. **Edge Redirect Domain**: The custom domain for employee shortlinks (default: `go.<company>.com`).
3. **Destination Allowlist Domains**: Whitelist authorized domains (e.g. `example.com,docs.example.com,github.com`) to prevent open redirect vulnerabilities.
4. **AI Inference Provider**: Choose from 4 supported inference tiers:
   - **OpenRouter** (Universal Gateway: several vendors through one key) *(Recommended)*
   - **Anthropic** (Direct API)
   - **OpenAI** (Direct API)
   - **Local Ollama** (self-hosted)
5. **Provider API Key / URL**: Ingests API token or endpoint.
6. **Slack Integration Credentials**: Prompts for Slack Bot User Token (`xoxb-...`), App-Level Token (`xapp-...`), and Signing Secret.
7. **File Generation**: Produces customized `.env` (with random HMAC SHA-256 webhook secret) and `slack-manifest.json`.

---

## CLI Options & Automation

Non-interactive flags are available for scripts:

```bash
node packages/create-elg-kit/bin/index.js [target-dir] [options]
```

| Flag | Description | Default |
| :--- | :--- | :--- |
| `-h, --help` | Show usage information and options | |
| `-v, --version` | Output version number | |
| `--dry-run` | Preview generated configurations without writing to disk | `false` |
| `-y, --yes, --non-interactive` | Skip prompts and accept default / CLI values | `false` |
| `-f, --force` | Overwrite existing `.env` or `slack-manifest.json` | `false` |
| `--dir <path>` | Directory to output files | Current working directory |
| `--company <name>` | Company / Organization name | `"Acme Corp"` |
| `--edge-domain <domain>` | Custom redirect domain | `go.<company>.com` |
| `--allowlist <domains>` | Comma-separated list of destination domains | `<company>.com,docs.<company>.com...` |
| `--app-domain <domain>` | Hostname for Slack webhook endpoints | `elg.<company>.com` |
| `--provider <name>` | `openrouter`, `anthropic`, `openai`, `ollama` | `openrouter` |
| `--api-key <key>` | API key for selected inference provider | |
| `--ollama-url <url>` | Endpoint URL for Ollama | `http://localhost:11434/v1` |
| `--slack-bot-token <tok>` | Slack Bot OAuth Token (`xoxb-...`) | |
| `--slack-app-token <tok>` | Slack App Token (`xapp-...`) | |
| `--slack-signing-secret <sec>` | Slack Signing Secret | |

### Non-Interactive Example

```bash
node packages/create-elg-kit/bin/index.js ./my-elg-deployment \
  --non-interactive \
  --company="Acme Corp" \
  --edge-domain="go.acme.com" \
  --allowlist="acme.com,docs.acme.com,github.com" \
  --app-domain="elg.acme.com" \
  --provider=openrouter \
  --api-key="sk-or-v1-..."
```

---

## Post-Setup Next Steps

Once files are generated:

1. **Install Dependencies:**
   ```bash
   corepack enable
   pnpm install
   ```

2. **Import Slack Manifest:**
   - Go to [api.slack.com/apps?new_app=1](https://api.slack.com/apps?new_app=1)
   - Choose **"From an app manifest"** and select your workspace
   - Paste or upload the generated `slack-manifest.json`
   - Under **"Install App"**, click **"Install to Workspace"**

3. **Deploy the Cloudflare Worker** (first set `ALLOWED_DOMAINS` in `packages/edge-redirect/wrangler.toml`; the wizard does not write it):
   ```bash
   cd packages/edge-redirect && npx wrangler deploy
   ```

4. **Start the ELG Agent:**
   ```bash
   pnpm build && pnpm dev
   ```

---

## License

Apache-2.0. Authored by Rodney Lewis & Sprintz.
