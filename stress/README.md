# Pharol CLI and HTTP MCP stress tests

## Overview
Offline stress, protocol, and soak testing harness for the Pharol CLI and `/api/mcp` HTTP endpoint. Uses a preloaded `fetch` mock (`mock.cjs`) with fake API keys and deterministic fixtures; never point it at a live server or use real keys. Standalone stdio MCP is not shipped and is out of scope.

## Interface
- `[mock.cjs:globalThis.fetch]` — Preload module (`node --require stress/mock.cjs`) replacing `globalThis.fetch` with `mockFetch` and setting `globalThis.__pharolMockInstalled = true`. Handles `POST https://api.tavily.com/search`, `GET https://example.org/{reader-fixture,reader-fallback,slow}`, `POST https://api.firecrawl.dev/v2/scrape`, and URL/body markers `slow-`, `timeout-`, `quota429-`.
- `[mock.cjs:PHAROL_MOCK_LOG]` / `[mock.cjs:PHAROL_MOCK_DELAY_MS]` / `[mock.cjs:TAVILY_API_KEY]` / `[mock.cjs:FIRECRAWL_API_KEY]` / `[mock.cjs:PHAROL_METRICS_PORT]` — Environment variables configuring JSONL request logging, response delay (default `30` ms), expected mock keys, and the `127.0.0.1` `GET /__metrics` listener (default `0`, disabled).
- `[run-protocol.cjs]` — Functional protocol smoke runner accepting `--cli`, `--mcp-url`, `--skip-mcp`, and `TAVILY_API_KEY` / `FIRECRAWL_API_KEY` / `PHAROL_MOCK_LOG`.
- `[run-load.cjs]` — Concurrency ramp (`[1, 5, 20]`) and hold-phase load runner accepting `--cli`, `--mcp-url`, `--ops` (default `30`), `--hold-ms` (default `300000`), `--skip-mcp`, `--server-pid`, `--run-id`, `--out` (default `stress/results.json`), and `TAVILY_API_KEY` / `FIRECRAWL_API_KEY` / `PHAROL_MOCK_LOG`.
- `[soak.cjs]` — Paced soak runner accepting `--server-pid`, `--mcp-url`, `--caps-url`, `--metrics-url`, `--warm-ms` (default `180000`), `--cold-ms` (default `180000`), `--control-ms` (default `120000`), `--fresh-prefix`, `--rate-per-sec` (default `40`), `--concurrency` (default `20`), `--out` (default `stress/soak-results.json`), and `PHAROL_MOCK_LOG`.

## Invariants
- `[mock.cjs:mockFetch]` — Never attempts real network access; unknown hosts and invalid URLs return HTTP `503` with `0` ms extra delay.
- `[mock.cjs:suffix]` — Full API keys are never logged; only the last-6 character suffix (or `'none'` when empty, or full string if length `<= 6`) is written to `PHAROL_MOCK_LOG`.
- `[mock.cjs:mockFetch]` — `quota429-` returns HTTP `429` only when the Tavily or Firecrawl key ends with `'-A'` (or matches `'fake-tavily-key-TEST0001-A'`), while plain and `'-B'` keys succeed.
- `[mock.cjs:log]` / `[mock.cjs:PHAROL_METRICS_PORT]` — Logging errors and metrics listener errors (e.g., `EADDRINUSE` across Next.js workers) are caught and ignored so they never crash the app under test.
- `[run-load.cjs:levelPrefix]` / `[run-load.cjs:main]` — Each `(RUN_ID, kind, concurrency, repeated)` level uses a unique query prefix to prevent cross-level cache reuse, and ramping stops if `unexpectedFailures / ops > 0.01` or RSS growth across levels `> 0.2`.
- `[run-load.cjs:runCliOnce]` — Spawns the CLI with `--require stress/mock.cjs`, `PHAROL_WEB_TRANSPORT='fetch'`, and kills the child with `SIGKILL` after a `30000` ms timeout.
- `[run-protocol.cjs:main]` / `[run-protocol.cjs:cliChecks]` / `[run-protocol.cjs:mcpChecks]` — Exits `1` on any failure (`failures > 0`); asserts invalid CLI args exit `2` with empty stdout and `'pharol: '` stderr prefix, API keys are absent from stdout/stderr, `SIGINT` terminates a `6000` ms-delayed read in `<1500` ms, `20` concurrent MCP calls return all `20` IDs without cross-talk, normalized CLI vs MCP outputs match, and `'-A'` key cooldown serves locally without upstream calls while `'-B'` succeeds without key leaks.
- `[soak.cjs:phase]` / `[soak.cjs:main]` — Uses distinct query prefixes (`<FRESH_PREFIX>-warm` vs `<FRESH_PREFIX>-cold-<i>`) so cache cannot bleed across phases, and sets `decision` to `'profile-retained-objects'` if `warm.heapGrowthPct > 5` or `cold.heapGrowthPct > 5`, otherwise `'no-rise-no-profile'`.

## Side Effects
- `[mock.cjs:globalThis.fetch]` — Mutates `globalThis.fetch` and sets `globalThis.__pharolMockInstalled = true` at module load.
- `[mock.cjs:log]` — Appends JSONL lines to `PHAROL_MOCK_LOG` via `fs.appendFileSync` when `PHAROL_MOCK_LOG` is set.
- `[mock.cjs:PHAROL_METRICS_PORT]` — Binds an unref'd HTTP server on `127.0.0.1:<PHAROL_METRICS_PORT>` when `> 0` and calls `globalThis.gc()` on `GET /__metrics`.
- `[run-load.cjs:main]` — Truncates `PHAROL_MOCK_LOG` at startup, spawns CLI child processes, sends HTTP `POST` requests to `MCP_URL`, reads `/proc/<SERVER_PID>/status`, and writes JSON output to `--out`.
- `[run-protocol.cjs:main]` — Truncates `PHAROL_MOCK_LOG` at startup, spawns CLI child processes (sending `SIGINT` and `SIGKILL` fallback), and sends HTTP `GET`/`POST` requests to `MCP_URL`.
- `[soak.cjs:main]` — Sends paced HTTP `POST` requests to `MCP_URL` and HTTP `GET` requests to `CAPS_URL` and `METRICS_URL`, reads `/proc/<SERVER_PID>/status` and `PHAROL_MOCK_LOG`, and writes JSON output to `--out`.

## Verification
- Run: `npm test`

## Setup and Execution Notes
Use Node 24 and run from the repository root.

```sh
npm ci
npm run build
npm run pack:cli
install_dir=$(mktemp -d)
npm install --prefix "$install_dir" ./leviant-labs-pharol-cli-0.1.1.tgz
export PHAROL_MOCK_LOG="$install_dir/mock.jsonl"
export TAVILY_API_KEY=fake-tavily-key-TEST0001
export FIRECRAWL_API_KEY=fake-firecrawl-key-TEST0002
export PHAROL_WEB_TRANSPORT=fetch
export PHAROL_METRICS_PORT=3106
export PHAROL_ORIGIN=http://127.0.0.1:3105
export PHAROL_CREDENTIAL_SECRET=$(node -p "'ab'.repeat(32)")
NODE_OPTIONS="--expose-gc --require $PWD/stress/mock.cjs" \
  ./node_modules/.bin/next start -H 127.0.0.1 -p 3105 &
test_server=$!
```

Wait for `curl -fsS http://127.0.0.1:3105/api/mcp` to succeed, then run the following from the same shell (or reuse the exact same exported settings). Restart the test server before repeating the protocol run so per-key cooldowns do not persist across runs.

```sh
node stress/run-protocol.cjs --cli "$install_dir/node_modules/.bin/pharol"
node stress/run-load.cjs --cli "$install_dir/node_modules/.bin/pharol" --ops 20 --hold-ms 10000
node stress/soak.cjs --warm-ms 120000 --cold-ms 120000 --control-ms 90000
kill "$test_server"
```

Use `--server-pid` with the **actual process serving** `/api/mcp` for Linux RSS sampling. For heap conclusions, first confirm that `/__metrics` reports that same PID and `gcAvailable: true`. The listener can otherwise be owned by the Next launcher. The runners are test-only; generated data stays separate from the archived snapshots.

## Benchmarks from the Android/Ubuntu test environment

- [Original ramp and hold](baselines/results-ramp-v1.json): higher-concurrency distinct search reused already cached inputs; the hold checked transport status and IDs, not payload validity. RSS rose, peaked, then leveled off before the end of the hold. This is not a leak diagnosis.
- [Fresh-input ramp](baselines/results-fresh-v2.json): 480 operations, zero recorded validation failures; all 20 fresh MCP search requests at each level reached the mock provider. A repeated uncached query produced 17 upstream calls at concurrency 20.
- [Paced soak](baselines/soak-results-v2.json): 13,200 requests at nominally 40 requests/s, zero recorded validation failures. Cold-query p95 was 102 ms and every cold search reached the mock. **The metrics listener and request-serving PIDs differed, so this snapshot cannot establish server heap stability or identify the source of RSS growth.**

The protocol runner is a functional smoke test, not a Streamable HTTP conformance suite. It does not verify the `notifications/initialized` acknowledgement or GET with `Accept: text/event-stream`. Live-provider behavior was not tested.
