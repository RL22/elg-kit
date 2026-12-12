# elg-kit extensions

Helper modules, JSON schemas and Slack handler sketches.

**None of this is registered in the Slack app.** The `handler.snippet.ts` files are not compiled, type-checked or tested, and some reference functions that do not exist (`core/harvest`). Only the plain JavaScript modules are tested.

| Path | What works (tested) | Not implemented |
| --- | --- | --- |
| `core/guard/scanner.js` | Regex scan and redaction for a fixed list of secret and internal-host patterns. It misses other secrets (for example Stripe keys, Google keys and `password=` strings). | Not in the Slack app path |
| `core/suggest/miner.js` | Keyword-based message scoring | Handler needs a user token; unverified |
| `core/repost/adapter.js` | Link stripping, 300-word cap, attribution line | Handler unverified |
| `core/impact/calculator.js` | Arithmetic on numbers you supply | `/impact`: no data source |
| `pack/kudos`, `pack/ama`, `pack/brief`, `pack/rebound` | Formatters that arrange only the inputs you pass | `/ama`, `/brief`, `/rebound`: no data source |
| `meta/cohort`, `meta/governance` | Roster matching, domain allowlist audit | No command |
| `meta/telemetry` | SQL schema only | Not connected |
| `shared/word-budget.js` | Word counting and trimming | |

```bash
corepack pnpm --filter @elg-kit/extensions test
```
