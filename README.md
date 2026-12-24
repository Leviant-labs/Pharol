# Pharol

A privacy-focused metasearch engine: fan out one query to ~40 independent
sources, fuse the results with reciprocal-rank fusion, and render them without
any server-side persistence of what you searched.

Pharol is a Next.js App Router application with its own ranking layer and a
self-hosted MCP server. Its DuckDuckGo web adapter adapts SearXNG request and
parsing logic directly into TypeScript (Google and Bing HTML scrapers have been
removed). No separate SearXNG service, Python runtime or `engines.yml` is
required.

## What it does

- **Unified web search** across core keyless engines (Wikipedia, DuckDuckGo
  HTML, Marginalia v2), a keyless-first AI provider pool (Keenable, Tavily,
  Parallel, Exa, You.com, Firecrawl, TinyFish, Jina), `grep.app` for code, and
  optional user/operator API keys for overflow and rate-limit headroom.
- **Vertical modes**: web, images, videos, news, code, science. Each vertical
  pulls from sources that actually have that kind of data (`grep.app`/GitHub/
  npm/crates/PyPI/Docs for code; OpenAlex/Europe PMC/Crossref/arXiv/PubMed/
  HAL/INSPIRE/DataCite/CORE/Exa for papers; regional open wires & Google News
  for news).
- **Configurable result fusion**: calibrated RRF (`rrf`), `consensus`,
  `weighted`, and `recency` modes over per-engine rank positions, with a
  single-family consensus bonus (`bing-news-index` deduplication), recency,
  lexical, regional-TLD, citation and repository-star boosts, and domain
  diversity dampening.
- **Query syntax & per-request policy overrides**: `site:`, `filetype:`,
  `"exact phrases"`, `-exclusions`, `intitle:`, time ranges, bangs (`!gh`,
  `!docs`, `!paper`, `!arxiv`, `!dataset`, `!news`, `!img`, `!vid`, `!wiki`,
  `!pkg`, `!so`, `!hn`, `!deepwiki`), and ephemeral `fusion`, `strategy`,
  `tier1`, `noAi`, `engines`, and `profile` overrides.
- **Instant answers** computed locally: arithmetic, unit conversion, time zones,
  color conversion, developer utilities, without a search request.
- **Reader mode**: server-side extraction with per-source handlers (Wikipedia,
  arXiv, GitHub, DeepWiki), subscription paywall protection, and a keyless-first
  external reader cascade (`jina-reader`, `keenable`, `firecrawl`, `tavily`,
  `parallel`, `exa`, `you`).
- **Local-first state & profile config**: history, bookmarks, and theme
  preferences live in `localStorage` (legacy active-engine `localStorage` keys
  are retired via `purgeLegacyEngineStorage()`), while search defaults, AI
  pools, fusion weights, and custom OPML RSS feeds persist in
  `~/.pharol/config.json` (managed via `/api/config`, the **Settings** dialog,
  or `pharol config`). Optional provider keys use an authenticated encrypted,
  HttpOnly cookie (`<= 2,500 B` payload budget) with an eight-hour expiry. No
  database is required.
- **MCP server** (compact 4-tool surface): `pharol_search`, `pharol_read`,
  `pharol_paper`, and `pharol_config` exposed identically over both
  `pharol mcp` (stdio NDJSON, recommended) and `/api/mcp` (HTTP JSON-RPC).
- **OpenSearch** descriptor at `/opensearch.xml` for browser search-bar
  integration.

## Architecture

```
app/page.tsx                  single-page shell, vertical routing, profile hydration
app/api/config/route.ts       local GET/PUT/DELETE profile & redacted cooldowns
app/api/search/route.ts       entry point; parses params & policy overrides
app/api/search/stream/route.ts incremental result batches (SSE)
app/api/answer/route.ts       optional Gemini synthesis over retrieved sources
components/                   vertical views, modals, Settings dialog (`components/settings/`)
lib/server-search.ts          runMetasearch(): engine fan-out, AI pools, health, fusion
lib/providers/                manifest + web (ddg/marginalia/grep-app), AI, & news adapters
lib/search/                   profile schema/storage, keyless-first runtime, fusion, OPML
lib/web-engines.ts            compatibility wrapper over DuckDuckGo & Marginalia adapters
lib/browser-transport.ts      in-process TLS/HTTP browser impersonation (`impit`)
lib/search-engine.ts          query parsing, ranking re-exports, HTML/markdown helpers
lib/server-cache.ts           split-tier (keyless/keyed) cooldown ledger & partitioned cache
lib/local-storage.ts          browser persistence (history, bookmarks, theme; legacy purge)
lib/provider-credentials.ts   encrypted per-user provider cookies (`2,500 B` cap)
lib/openalex.ts               scoped OpenAlex cache, quotas and metadata
lib/paper-tools.ts            integrated Paper Search workflows
lib/instant-tools.ts          deterministic instant answers
```

Every engine is wrapped by `trackEngine()` / runtime tier executors, which
record status, tier (`keyless` | `keyed`), item count and latency into an
`engineHealth` array that the UI renders cleanly. Upstream `429`/`402`/challenge
responses enter split-tier cooldowns (`keyless` vs `keyed`) so a rate-limited
keyless tier overflows cleanly to a configured key without blocking other paths.

Search responses are cached in process memory (`180s` TTL, up to `100` entries),
partitioned by query, active profile hash, tier provenance, and category key
hash so keyed results and user-supplied credentials are never leaked across
callers.

## System Overview

Pharol fans out a single user or MCP query across web, AI, news, code, media,
and academic sources under a keyless-first execution policy, fuses results
in-process via configurable rank fusion (`rrf`, `consensus`, `weighted`,
`recency`), and avoids any remote database or search-history storage. State is
split between browser `localStorage` (history, bookmarks, UI preferences),
`~/.pharol/config.json` (local search profile & OPML feeds), an optional
AES-256-GCM encrypted `HttpOnly` cookie (`__Host-` in production, `2,500 B`
cookie budget) for user-supplied provider keys, and an ephemeral per-process
split-tier LRU cache + cooldown ledger.

## Subdirectories & System Boundaries

- `app`: [app/README.md](./app/README.md) - Next.js App Router root (`layout.tsx`, `page.tsx`, `globals.css`), `/opensearch.xml`, and backend API routes under `./app/api/README.md`.
- `components`: [components/README.md](./components/README.md) - Client-side React UI components including Optical Void Glass primitives (`OpticalVoidCanvas`, `OpticalGlassPane`), navigation, landing widgets, vertical search views, AI synthesis (`UnifiedAnswerBox`), native `<dialog>` Settings tabs (`components/settings/`), and `ReaderModeModal`.
- `hooks`: [hooks/README.md](./hooks/README.md) - Client-side React hooks (`useIsMobile`) for responsive viewport detection.
- `lib`: [lib/README.md](./lib/README.md) - Core metasearch orchestration (`runMetasearch`), modular adapters under `lib/providers/`, profile/runtime/fusion under `lib/search/`, `impit` browser transport, split-tier caching/cooldowns, news/reader/OpenAlex/paper tools, AES-256-GCM credential sealing, MCP tool definitions, and CLI entry point.
- `scripts`: [scripts/README.md](./scripts/README.md) - CLI staging (`stage-cli.cjs`), offline fetch fixtures (`fixtures/cli-fetch.cjs`), and CLI subprocess E2E tests (`cli.test.cjs`).
- `stress`: [stress/README.md](./stress/README.md) - Offline stress, protocol, and soak testing harness (`mock.cjs`, `run-protocol.cjs`, `run-load.cjs`, `soak.cjs`) using a preloaded `globalThis.fetch` mock.

## Global Invariants

- **Zero server-side query history**: Search queries, history, and bookmarks are never stored in a server database; history and bookmarks live in browser `localStorage` while local search settings live in `~/.pharol/config.json` (and `/api/config` enforces loopback + same-origin guards).
- **Tier & credential cache isolation**: `runMetasearch` partitions cache keys by tier provenance and `computeCategoryKeyHash`, and `provider-credentials` binds encrypted cookies to `sameOrigin(req)` (`<= 2,500 B` sealed payload budget) with `Cache-Control: private, no-store` and `Vary: Cookie`.
- **Engine-family consensus fairness**: `deduplicateAndRank` / `fuseAndRankResults` groups `duckduckgo-news` and `bing-news` under `bing-news-index` so multi-engine consensus bonuses are awarded at most once per distinct engine family.
- **Explicit split-tier cooldowns**: `duckduckgo` raises `cooldown` on anomaly/challenge pages and HTTP `429`/`402`/`403` errors enter `keyless` vs `keyed` cooldown records in `server-cache.ts` rather than masking blocks as empty successes.
- **Compact 4-tool MCP contract**: `SEARX_MCP_TOOLS` (`lib/mcp-tools.ts`) exposes exactly 4 tools (`pharol_search`, `pharol_read`, `pharol_paper`, `pharol_config`) with fail-closed `-32602` validation on policy arguments; `pharol_config` mutations (`set`, `reset`) are restricted to stdio or verified same-origin loopback HTTP.

## Global Side Effects

- **Outbound HTTP/HTTPS & JSON-RPC requests**: Initiated by `lib/` adapters (`browserFetch`, `web-engines`, `server-search`, `news-service`, `reader-service`, `openalex`, `paper-tools`) and `app/api/` routes (`answer`, `suggest`, `weather`).
- **In-process memory state**: `server-cache.ts` (`searchCache`, `engineCooldownUntil`), `web-engines.ts` (`ddgTokens`), `openalex.ts` (`cache`, `limits`, `pending`), and `browser-transport.ts` (`clients`) mutate module-scoped `Map`s.
- **Browser storage & DOM**: `lib/local-storage.ts` and `components/` read/write `localStorage`, mutate `document.documentElement.classList` (`dark`), and manage `navigator.clipboard` / `window.history.pushState`.
- **HTTP-only cookies & environment**: `app/api/providers` sets/clears `PROVIDER_COOKIE`; `lib/provider-config.ts`, `lib/provider-credentials.ts`, and `app/api/answer` read `process.env` secrets/keys.

## System Verification

- Run: `npm test`
- CLI subprocess tests: `npm run test:cli`
- Lint: `npm run lint`

## AI answers (optional)

`/api/answer` is **prompt-grounded, not tool-grounded**: the browser posts the
top 8 results it already retrieved, the server assigns them citation slots
`[1]…[n]`, enriches the top two non-Wikipedia URLs with `r.jina.ai` inside a
1.4 s budget, and asks the model to return JSON
`{ summary, keyPoints, citedIndices }` constrained by `responseSchema`. Gemini's
own search/grounding tool is never called, so "grounded" here means *constrained
to the supplied snippets and excerpts*, not *verified against Google*.

```ts
model: 'gemini-4-hydrogen'                 // hardcoded, no env override
thinkingConfig: { thinkingLevel: LOW }
responseMimeType: 'application/json'       // schema-enforced
```

- With no `GEMINI_API_KEY`, answers degrade to a deterministic
  `instant-synthesis` path: lead sentence from the top snippet plus up to three
  cited key points, assembled in code. The UI labels which one it got.
- Answers are fetched automatically after every search that returns results,
  and again on follow-up questions (last 4 turns of history are included in the
  prompt).
- Follow-ups reuse the same model and a `{ answer, citedIndices }` schema.

## Running it

Requires Node 20+ (Node 22 or 24 recommended). Browser impersonation uses a
prebuilt native `impit` module; keep npm optional dependencies enabled. Linux
(glibc/musl), macOS and Windows x64/arm64 builds are supported. The Linux x64
binary adds approximately 11 MB; no browser installation or helper service is
required.

```bash
npm install
npm run dev      # http://localhost:3000
```

Use `npm ci` for subsequent installs from `package-lock.json`.

`GEMINI_API_KEY` is optional end-to-end. It enables `/api/answer` (synthesis
with inline citations); search, reader mode, verticals and MCP all work without
it.

### Optional provider keys

All of these are optional. Unset means the provider runs in its keyless public
mode where one exists.

```bash
EXA_API_KEY=          # Exa MCP: keyless baseline, key raises limits
PARALLEL_API_KEY=     # Parallel MCP
TAVILY_API_KEY=       # Tavily: keyless via X-Tavily-Access-Mode
FIRECRAWL_API_KEY=    # Firecrawl: /v2/search is keyless
KEENABLE_API_KEY=     # Keenable MCP (public keyless /mcp-public -> keyed /mcp)
TINYFISH_API_KEY=     # TinyFish web/news search
YOU_API_KEY=          # You.com search/extract
MARGINALIA_API_KEY=   # Marginalia v2 (`public` keyless -> keyed `API-Key`)
JINA_API_KEY=         # Jina Reader & Search (`r.jina.ai` / `s.jina.ai`)
CONTEXT7_API_KEY=
SEMANTIC_SCHOLAR_API_KEY=
CORE_API_KEY=
OPENALEX_API_KEY=
GITHUB_TOKEN=         # raises GitHub search rate limit
```

### Secure user-supplied keys

Users add their own keys in **Settings → Keys & Quotas** (`PROVIDER_MANIFEST`-driven fields across Context7, Semantic Scholar, CORE, OpenAlex, GitHub, Exa, Firecrawl, Tavily, Parallel, Keenable, TinyFish, You.com, Marginalia, and Jina, plus a trusted self-hosted OpenDeepWiki endpoint). OpenAlex links to its free-key settings page. Pharol does not register accounts or request verification emails on their behalf. Empty fields preserve saved keys; individual removal, replacement, removal of all keys, and a `2,500 B` cookie budget meter are available. When a provider is used by search, news, answer grounding, or reader mode under `keyless-first` (or `keyed-first`), the requesting user's key overflows or takes precedence over operator defaults as configured. Saved keys are never returned to the UI. Old plaintext `pharol_user_provider_config` localStorage entries are deleted on app startup; users must re-enter them.

The administrator configures one server-side encryption secret, shared across
all replicas, before enabling saves:

```bash
# Generate 32 random bytes and put the resulting hex value in the deployment's
# secret manager as PHAROL_CREDENTIAL_SECRET. Do not commit it.
openssl rand -hex 32
```

`PHAROL_CREDENTIAL_SECRET` must contain 64 hex characters. For local development,
save it in the gitignored `.env.local`. Deployments should provide their own
secret through runtime environment variables. The secure
settings endpoint refuses saves when the secret is absent. Set
`PHAROL_ORIGIN=https://your-pharol-host.example` when a reverse proxy exposes
HTTPS but forwards internal HTTP; it fixes the expected origin for CSRF checks.
Use HTTPS for hosted installations. Localhost HTTP is supported for development.

Keys are AES-256-GCM encrypted in a host-only, HttpOnly, SameSite=Strict cookie,
expiring after eight hours, and using the Secure, host-only `__Host-` cookie
prefix in production (Path=/, no Domain attribute).
Saves require same-origin JSON requests with bounded sizes. Status responses
contain booleans only and use `private, no-store`. Keys are decrypted server-side
for the requesting browser's provider calls. They are not stored in a database,
shared search cache or browser JavaScript storage. Rotating the encryption secret
invalidates existing saved cookies; removing a cookie does not rotate the upstream
provider's actual key. The deployment operator must be trusted with provider keys.

External MCP clients can use explicit `x-pharol-*-key` headers (see
`lib/user-provider-headers.ts`). They do not inherit another browser's cookies.

### Standalone CLI & Compact 4-Tool MCP

Install `@leviant-labs/pharol-cli` (`AGPL-3.0-or-later`) and put `pharol` on `PATH` using any method below:

**macOS / Linux (`curl`, no sudo required):**

```sh
curl -fsSL https://raw.githubusercontent.com/Leviant-labs/Pharol/main/install.sh | sh
```

**Windows (PowerShell):**

```powershell
irm https://raw.githubusercontent.com/Leviant-labs/Pharol/main/install.ps1 | iex
```

**npm (recommended if Node.js `>=20.18.1` is installed):**

```sh
npm install -g @leviant-labs/pharol-cli
# Or run the MCP server directly without a global install:
# npx -y @leviant-labs/pharol-cli mcp
# Or install from the GitHub Release tarball:
# npm install -g https://github.com/Leviant-labs/Pharol/releases/download/v0.3.0/leviant-labs-pharol-cli-0.3.0.tgz
```

**From a source checkout:**

```sh
npm ci && npm run install:cli
```

Quick start:

```sh
pharol --version
pharol search --json "!news from:today in:portugal"
pharol search --json --fusion rrf --no-ai "sqlite wal mode"
pharol read --format markdown https://en.wikipedia.org/wiki/Lisbon
pharol paper search --sources fast "retrieval augmented generation"
pharol plugin install antigravity   # or: claude | opencode | cursor | dsh
pharol ui                           # launch the web UI (http://localhost:3000)
pharol keys list
pharol config show
pharol config set fusion.method consensus
pharol mcp   # stdio NDJSON MCP server exposing 4 tools
```

The CLI requires Node 20.18.1+ and uses `impit` (keep npm optional dependencies enabled),
without installing Next.js or React or needing a running web server.

- **Shared encrypted credential vault:** On local/self-hosted installs (`PHAROL_CREDENTIAL_STORE_MODE=auto|local|cookie-only`), API keys saved via **Settings → Keys & Quotas** or `pharol keys set <provider> [--stdin]` are encrypted with AES-256-GCM in `~/.pharol/credentials.enc` (honoring `PHAROL_DATA_DIR`) and shared across Web UI, CLI, local stdio MCP (`pharol mcp`), and local HTTP `/api/mcp`. Hosted/proxied deployments fail closed to isolated per-browser `HttpOnly` cookies.
- **4-tool MCP surface (`pharol_search`, `pharol_read`, `pharol_paper`, `pharol_config`):** Exposed identically over both `pharol mcp` (stdio, recommended) and `/api/mcp` (HTTP JSON-RPC). Mutating `pharol_config` actions (`set`, `reset`) are restricted to stdio or verified same-origin loopback HTTP.
- **AI client plugin & skill bundle:** Ready-to-install bundle in `packages/plugin/` (`plugin.json`, `mcp_config.json`, `skills/pharol/SKILL.md`, `references/operators-and-engines.md`, `rules/AGENTS.md`).
- **DeepSeek Harness native bundle:** `node packages/cli/dist/cli.js plugin install dsh --target <dir>` stages the self-contained [Pharol DSH bundle](./packages/dsh-plugin/README.md) (the same installer is `pharol plugin install dsh` once this CLI build is published). Add that folder in DSH **Settings → Plugins → Add plugin → local directory**. It registers the same Pharol skill and four tools through DSH's MCP client, and adds **Settings → Pharol** for provider keys, engines, AI fallback, fusion and reader policy. It inherits provider keys saved in DSH Models and environment variables without copying them into config. Build from a checkout with `npm run build:dsh`, test with `npm run test:dsh`. The native bundle requires DSH 0.3.0-rc.5 or newer in the 0.3 line.
- **License:** Pharol is distributed under **AGPL-3.0-or-later** (see root [LICENSE](./LICENSE) and [third_party/searxng/NOTICE.md](./third_party/searxng/NOTICE.md)) because it includes a SearXNG-derived DuckDuckGo adapter.
- Run `npm run test:cli` for subprocess tests and `npm run smoke:cli` to pack, install, and smoke-test the tarball (including `impit` and the stdio MCP handshake).

### Calling the engine from Node

`runMetasearch`, `searchNews`, and `readWebpage` are Node functions in
`lib/server-search.ts`, `lib/news-service.ts`, and `lib/reader-service.ts`.
They take plain inputs and do not import Next.js or handle cookies. Callers supply
`userConfig` and/or `providerDefaults` explicitly; the hosted HTTP/MCP entry points
obtain these from the request and environment. These are internal source entry points,
not a published SDK.

### Integrated Paper Search

The existing `/api/mcp` exposes these additional in-process TypeScript tools:

| Tool | Behavior |
| --- | --- |
| `search_papers` | Multi-source paper search and DOI/URL deduplication; `fast` default uses OpenAlex, Crossref, arXiv, PubMed, Europe PMC; `fastest` uses OpenAlex/Crossref; `all` uses Pharol's eleven supported academic sources. |
| `get_paper` | Exact DOI/OpenAlex-ID lookup, authors, abstract, references and separate OA landing/PDF links. |
| `get_citing_papers` | One-hop papers citing a work, sorted by citation count. |
| `get_referenced_papers` | One-hop references, sorted by citation count. |
| `get_paper_fulltext` | Text from indexed PMC XML or modern arXiv HTML, up to 4 MB retrieved and 50,000 characters returned. Explicitly reports unavailable text; does not download arbitrary publisher PDFs. |
| `openalex_status` | Credential configuration status and current OpenAlex quota without revealing keys. |

No additional MCP server, Python runtime, database or dependency is required.
This adapts Paper Search workflows rather than every upstream connector; see
`third_party/paper-search/NOTICE.md` for the pinned MIT-licensed sources and scope.

OpenAlex uses bearer headers, a three-minute credential-scoped metadata cache,
in-flight deduplication, bounded concurrency and conservative 10/s anonymous or
30/s keyed rate caps. HTTP 429 cooldowns honor Retry-After and quota-reset headers
per credential. Search avoids extra concept-overview requests. Relationship tools
accept only DOI/OpenAlex IDs, fetch at most five pages/one graph hop, and report
truncation and skipped records. Provider failures remain explicit. Cached metadata
and limit state are per-process; multiple replicas still share upstream quotas.


## Tests

The tests use `node:test` and import TypeScript directly through `tsx`:

```bash
npm test
```

The suites cover query syntax parsing, URL normalization, rank fusion and
deduplication, OpenAlex abstract reconstruction, markdown-to-reader conversion,
HTML entity decoding, access classification, MCP JSON-RPC framing, and the MCP
tool schema.

## Known limitations

- **HTML SERPs remain subject to upstream blocking.** DuckDuckGo HTML search
  now runs via SearXNG-derived POST/GET form requests with Firefox 144 TLS/HTTP
  impersonation through an in-process native `impit` client (`lib/providers/web/duckduckgo.ts`),
  using cached `vqd` pagination tokens; Google and Bing HTML scrapers have been
  removed. Anomaly/challenge pages and HTTP `429`/`403` responses are recorded
  as cooldowns rather than empty successes. Certificate verification stays
  enabled; connections are pooled without cookie persistence across sessions,
  and this transport does not execute JavaScript or solve CAPTCHAs. See
  `third_party/searxng/NOTICE.md`.
- **Hosts requiring an outbound proxy** should configure their runtime's proxy
  transport. With Node 24, `NODE_USE_ENV_PROXY=1 npm run dev` enables the
  standard `HTTP_PROXY`/`HTTPS_PROXY` environment variables for native fetch.
  The impersonating transport uses its native client's environment proxy
  support, including `NO_PROXY`. It adds no proxy provider or IP rotation.
- **Ordinary-fetch comparison:** set `PHAROL_WEB_TRANSPORT=fetch` before starting
  the app to disable impersonation explicitly. The default is `impersonate`.
  There is no silent fallback when the native client fails. The browser
  transport currently serves DuckDuckGo and regional wire RSS fetches; other
  adapters and reader mode keep their existing transport. Next.js standalone
  output includes the native dependency; it requires a Node server, not an Edge
  runtime.
- **Pagination is partial.** Exa, Parallel, Tavily, Firecrawl and Keenable emit
  nothing past page 1, as does the science concept-overview task, so later pages
  are thinner than the first.
- **OpenAlex without a key is budget-shared.** The API serves keyless requests
  from one free daily allowance tied to the caller's IP ("$0.10 with everyone on
  your network's IP address"), so a busy host or shared NAT will start getting
  throttled. Set `OPENALEX_API_KEY` for anything beyond light use.
- **Zero-result fallback is synthetic.** When a first-page web query returns
  nothing, Pharol injects two hand-built entries pointing at Wikipedia and
  GitHub search. They are navigational aids, not search hits, and are labeled
  with their engine.
- **`/api/reader` and `/api/mcp` are unauthenticated.** The reader fetches a
  caller-supplied URL. Before exposing this deployment publicly, add a host
  allowlist / private-range block to `app/api/reader/route.ts` and put auth or
  rate limiting in front of `/api/mcp`.
- **`/api/answer` sends the query, snippets and page excerpts to Gemini** when a
  key is configured, and fetches the top two result URLs through `r.jina.ai`
  first. Search itself does not require it.
- The in-memory result cache is per-process; multiple instances do not share it.

## License

The SearXNG-derived adapters are AGPL-3.0-or-later; attribution, pinned source
links and the license text are in `third_party/searxng/`. The Paper Search adaptations include their MIT attribution in
`third_party/paper-search/`. No project-wide license for the remaining code has
been declared.
