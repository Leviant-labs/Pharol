# Pharol Core Library (`lib`)

## Overview
`lib` contains Pharol's core metasearch orchestration, modular web/AI/news adapters (`lib/providers/`), profile/fusion/runtime scheduling (`lib/search/`), news aggregation, webpage extraction, academic paper tooling, ranking, split-tier cooldown & caching, browser-impersonation transport, credential sealing, client local-storage persistence, MCP tool schemas, and CLI entry point. It is shared across the Next.js API routes, frontend client components, and CLI package.

## Interface & Subdirectories
- **Modular Providers & Search Runtime**
  - `[providers/manifest.ts]`, `[providers/types.ts]`, `[providers/http.ts]`: Provider capability registry (`PROVIDER_MANIFEST`, `getCapabilitiesEnvMap()`, `getUserConfigFields()`, `getDefaultEngineWeights()`, `getEngineFamilies()`, `isKnownProviderId()`), adapter interfaces, and bounded JSON-RPC/HTTP helpers (`fetchWithDeadline`, `callMcpTool`, `parseMcpJsonRpcEnvelope`).
  - `[providers/web/*]`: `duckduckgo.ts`, `marginalia.ts`, `grep-app.ts` (relative-import web & code search adapters).
  - `[providers/ai/*]`: `keenable.ts`, `tavily.ts`, `parallel.ts`, `exa.ts`, `you.ts`, `tinyfish.ts`, `firecrawl.ts`, `jina.ts`, `reader-helper.ts`.
  - `[providers/news/*]`: `gnews-decoder.ts`, `regional-wires.ts`, `wire-domains.ts` (zero-import browser-safe domain constants).
  - `[search/profile-schema.ts]`, `[search/profile.ts]`, `[search/storage.ts]`: Validated `SearchProfile` schema, presets (`balanced`, `zero-ai`, `max-recall`), per-request override parsers (`parsePolicyOverridesFromParams`, `parsePolicyOverridesFromArgs`), atomic JSON storage (`~/.pharol/config.json` & `gnews-url-cache.json`), and stat cache.
  - `[search/runtime.ts]`, `[search/fusion.ts]`, `[search/opml.ts]`, `[search/url-utils.ts]`: Keyless-first scheduler (`executeWithKeylessFirst`, `executeAiPoolSlot`), calibrated RRF/consensus/weighted/recency fusion (`fuseAndRankResults`), OPML import/export, and SSRF-safe `validateFeedUrl`.
- **Shared Contracts & Utilities**
  - `[search-types.ts]`: Shared TypeScript unions and response contracts (`SearchCategory`, `SearchRegion`, `SearchResult`, `SearchResponse`, `ReaderContent`, etc.).
  - `[utils.ts]`: `cn(...inputs)`.
  - `[browser-transport.ts]`: `BrowserProfile`, `BrowserRequestInit`, `browserFetch(url, init?, browser?)`.
- **Metasearch & Web Compatibility**
  - `[server-search.ts]`: `RunMetasearchOptions`, `runMetasearch(options)`.
  - `[web-engines.ts]`: Thin compatibility barrel exposing `WEB_ENGINES` (`duckduckgo`, `marginalia`), `WebEngine`, `WebEngineError`, `duckduckgo`, `marginalia`, `buildWebRequest`, `parseWebResponse`, `searchWebEngine`.
  - `[search-engine.ts]`: Query syntax parsing (`BANG_SHORTCUTS`, `parseSearchSyntax`), news access/cluster utilities, MCP text parsers, `sanitizeTrustedBaseUrl`, `buildRepoWikiLinks`, and re-exported fusion helpers.
  - `[server-cache.ts]`: Split cooldown ledger (`isCooldownActive`, `recordCooldown`, `recordSuccess`, `snapshotKeylessStatus`, `snapshotRedactedCooldowns`), tier/key-partitioned cache keys (`buildSearchCacheKey`, `computeCategoryKeyHash`), and bounded response cache.
- **News, Reader, Academic & Instant Tools**
  - `[news-service.ts]`: Keyless-first news aggregation, regional wire packs, custom OPML feeds, sports noise filtering, and cluster extraction (`searchNews`).
  - `[reader-service.ts]`: `ReaderError`, `readWebpage(url, context?)` with paywall protection and keyless-first extraction fallback.
  - `[openalex.ts]`, `[paper-tools.ts]`, `[instant-tools.ts]`: OpenAlex HTTP/ID utilities, academic MCP paper tools, and deterministic instant answer evaluators.
- **Provider Configuration, Credentials & MCP**
  - `[provider-config.ts]`, `[provider-credentials.ts]`, `[user-provider-headers.ts]`: Operator env resolution (`readOperatorProviders`, `resolveProviderConfig`), sealed HTTP-only cookie credential helpers (`PROVIDER_COOKIE`, `sameOrigin`, `requestProviderContext`), and MCP header forwarding.
  - `[mcp-tools.ts]`: `SEARX_MCP_SERVER_INFO`, `SEARX_MCP_TOOLS` (including policy override schemas), JSON-RPC helpers.
- **Client Persistence & CLI**
  - `[local-storage.ts]`: Client preferences, history (`<= 50`), bookmarks, `purgeLegacyEngineStorage()`, `purgeLegacyProviderKeys()`, and `clearAllLocalData()`. Legacy `searx_active_engines` persistence is retired.
  - `[cli.ts]`: Standalone CLI (`pharol search` with `--fusion`/`--strategy`/`--tier1`/`--no-ai`/`--profile`, `pharol read`, and `pharol config {show,set,edit,export,import,reset}`).

## Invariants
- All modules under `lib/providers/` and `lib/search/` (plus root modules staged by `scripts/stage-cli.cjs`) use relative imports only (no `@/` aliases) so `packages/cli` compiles independently of Next.js.
- `[server-cache.ts]` partitions keyless vs keyed cooldowns (`'keyless'` vs `'keyed'`) and separates cached responses across tiers/credential sets; redacted cooldown snapshots never include key material.
- `[search/profile-schema.ts]` performs strict SSRF URL and provider ID validation on writes (`validateProfileForWrite`), while `[reader-service.ts]` refuses to forward subscription-gated articles to external extractors.
- `[local-storage.ts]` no longer persists or migrates active engine sets (`purgeLegacyEngineStorage` removes legacy `searx_active_engines` / `searx_active_engines_v` keys).

## Verification
- Run: `npm test && npm run build:cli && npm run test:cli`
