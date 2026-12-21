# Pharol Core Search Schema, Keyless-First Quota Scheduler & User-Editable SearchProfile

*   **Author:** davidmgomes98-del (Leviant.labs)
*   **Status:** Proposed
*   **Date:** 2026-12-02

--------------------------------------------------------------------------------

## Overview

Pharol is a local, self-hosted, single-user metasearch engine serving a Next.js Web UI, a standalone CLI (`pharol-cli`), a Model Context Protocol (MCP) server ([lib/mcp-tools.ts](../../lib/mcp-tools.ts)), and a future mobile backend from one machine. Because all outbound traffic originates from the user's own IP address, keyless per-IP search quotas belong entirely to that user rather than being diluted across multi-tenant servers.

This design restructures Pharol's search, news, vertical, and page-reading pipelines around three principles:

1.  **Maximize zero-setup keyless capacity first (Tier 1)** and preserve **free-tier API keys strictly for overflow, key-only providers, and key-only capabilities (Tier 2)**.
2.  **Assign a distinct primary keyless AI engine to each AI-enabled category and the reader pipeline** (`all` -> Keenable, `code` -> Parallel, `science` -> Exa, `news` explicit queries -> TinyFish, `images` -> Firecrawl, `reader` -> Jina `r.jina.ai`; `videos` uses `0` AI calls) alongside open native indexes, eliminating primary-slot rate-limit contention across tabs.
3.  **Make the entire runtime routing and ranking policy user-editable** from the Web UI Settings modal, CLI, and MCP parameters via a single declarative JSON profile (`SearchProfile`) stored separately from secret API keys.

## The Problem

The current implementation in [lib/server-search.ts](../../lib/server-search.ts), [lib/web-engines.ts](../../lib/web-engines.ts), [lib/news-service.ts](../../lib/news-service.ts), [lib/reader-service.ts](../../lib/reader-service.ts), and [app/page.tsx](../../app/page.tsx) has six defects verified against the codebase and live provider probes (`2026-12-01`–`2026-12-02`):

1.  **Excessive per-query fan-out burns keyless quotas immediately**: A normal `'all'` query dispatches ~14 web and AI tasks plus an unconditional ~14-call `codeTask()` across 12 code engines at `lib/server-search.ts:2816` (~28 outbound calls per query). The Web UI ([app/page.tsx](../../app/page.tsx)) also appends ~35 default engine IDs to `?engines=` across three sites (`app/page.tsx:222-225`, `:335-338`, and `:382-385`).
2.  **Keyed-first execution drains user free-tier keys while keyless endpoints are healthy**: Adding an API key switches existing providers (`exa`, `keenable`, `tavily`, `firecrawl`, `tinyfish`, `parallel`) onto keyed calls immediately across `'all'`, `code`, `news`, and `reader`. Additionally, `lib/server-search.ts:236,311,2825` bypasses the response cache whenever `hasUserOverrides` is true (any user-supplied provider key is present), causing repeated queries to spend credits on every run.
3.  **Broken scrapers and misclassified rate limits**:
    *   Google Web and Bing Web require headless browsers or return CAPTCHAs without Chromium; `FreeSerp` relies on an untrusted third-party proxy endpoint; `DDG Instant` (`ddgInstantTask`, `lib/server-search.ts:726`) duplicates Wikipedia/Wikidata with low utility; and `Mojeek` was evaluated during live probing and excluded because `www.mojeek.com/search` returned a CAPTCHA without headless Chromium.
    *   DuckDuckGo HTTP `202` passes `response.ok` at `lib/web-engines.ts:165` and falls through lines `164-167` to `parseWebResponse`, whose challenge check at `lib/web-engines.ts:98` omits `.anomaly-modal` and returns empty results instead of `cooldown`.
    *   Marginalia's legacy host (`api.marginalia.nu`) times out (`>7s`).
    *   Tavily MCP returns HTTP `200` with JSON `monthly_cap_reached_bonus_eligible` while Tavily REST succeeds; You.com returns rate limits as HTTP `200` MCP `isError: true`.
    *   `grep.app` returns HTTP `429` to plain `fetch` but HTTP `200` JSON (`315 ms`) via `browserFetch` (`lib/browser-transport.ts`, using `impit`, a browser-fingerprint-impersonating HTTP client configured with `firefox144` TLS/HTTP2 profiles).
4.  **Quota cannibalization and redundant vertical fan-out**:
    *   `news` fires 3 quota-limited AI providers (`TinyFish`, `Firecrawl`, and `Tavily`) in parallel via both `lib/news-service.ts` and duplicate `newsTask()` in `lib/server-search.ts:828-1039` on every News load—including passive topic browsing—while stripping Google News RSS (`lib/news-service.ts:946`, whose opaque `news.google.com/articles/<token>` redirects require Google's internal `Fbv4je` `batchexecute` RPC to reveal publisher URLs) and hardcoding Portuguese direct feeds instead of resolving regional feeds from settings or locale.
    *   `science` fans out across 11 overlapping academic APIs (including slow `OpenAIRE` `2.7s`, `264 KB` `DataCite`, redundant 2-call `PubMed` already covered by `412 ms` `Europe PMC`, and `arXiv` without `403`/`429` cooldown detection).
    *   `reader` ([lib/reader-service.ts:809-814](../../lib/reader-service.ts#L809-L814)) executes a static `tryJinaReader -> tryFirecrawlReader -> tryKeenableReader` waterfall in keyed-first mode without shared keyless cooldown tracking or failure-aware branching that skips `Keenable` on Cloudflare `403`/`503` challenges or empty `<noscript>` Single Page Application (SPA) shells, and [app/api/answer/route.ts:195](../../app/api/answer/route.ts#L195) calls `r.jina.ai` directly without sharing Jina's `20 req/min` cooldown budget.
5.  **Hardcoded orchestration with 10-file provider drift**: Engine defaults, fallback order, strategy, and ranking are hardcoded across `lib/server-search.ts` and [lib/search-engine.ts](../../lib/search-engine.ts), while provider metadata is duplicated across 10 files (`search-types.ts`, `provider-config.ts`, `user-provider-headers.ts`, `capabilities/route.ts`, `PrivacyModal.tsx`, `AdvancedSearchPanel.tsx`, `local-storage.ts`, `search-engine.ts`, `mcp-tools.ts`, `cli.ts`). Users cannot edit runtime engines, fallback chains, or fusion methods from the UI or CLI.
6.  **CLI packaging mismatch**: [`scripts/stage-cli.cjs`](../../scripts/stage-cli.cjs) copies a flat file list that misses nested directories and `lib/news-service.ts`, blocking clean reuse of modular core files across Web UI, CLI, and MCP.

## Goals

*   **Cut normal `'all'` traffic to 5 logical slots (`6–8` raw HTTP calls)**: Run Wikipedia (plus optional Wikidata when an entity QID is resolved), paced DuckDuckGo (with `vqd`, DuckDuckGo's per-query pagination/verification token), Marginalia v2, **1 priority-ordered keyless AI slot** (Keenable primary, failing over to Tavily REST on cooldown or 2-slot expansion when DuckDuckGo cools down or returns `< 3` hits; `You.com` stepping in when DDG cools down), plus lightweight Bing/Google News RSS highlights (with eager `Fbv4je` decoding disabled on `'all'`). A non-code, non-news `'all'` search dispatches `<= 5` core web/AI HTTP calls, and `codeTask()` runs only when `searchIntent.isCode` is true.
*   **Enforce keyless-first execution across Web UI, CLI, MCP, and Reader**: Never spend a user's free-tier API key while any healthy Tier 1 keyless peer remains in that slot; fix the `!hasUserOverrides` cache bypass with tier-partitioned cache keys (`'keyless'` shared vs `'keyed:' + categoryKeyHash` isolated) and split cooldowns (`provider:keyless` vs `provider:keyed:<sha256_12hex>`).
*   **Isolate primary keyless AI quotas 1-to-1 across verticals** (see Section 4 for exact chains):
    *   `all`: **Keenable** (`1,000 req/hr`, `275 ms`, `17%` DDG overlap) -> `Tavily REST` -> `You.com` (DDG-down substitute).
    *   `code`: **Parallel** (`search.parallel.ai/mcp`, `Mcp-Session-Id` + `>= 1.5s`) -> `Exa` -> `Keenable`; signal-gate native engines (`GitHub`, `Stack Overflow`, `grep.app` via `browserFetch`, `Context7`, plus language-gated `npm`/`Crates.io`/`PyPI`/`MDN` and capped `DeepWiki`).
    *   `science`: **Exa** (`publication` | `pdf`, dedicated `150/day`, `<= 2 QPS`) -> `Keenable` -> `Parallel`; trim default fan-out to 4 core APIs (`OpenAlex` tracking its virtual `$0.10/day` allowance via `x-ratelimit-remaining-usd` -> `$1.00/day` free key, `Europe PMC`, `CrossRef`, `arXiv` with `403`/`429` cooldown) + gated `Semantic Scholar` / `INSPIRE-HEP` / `HAL` + keyed Jina (`search_ssrn`, `extract_pdf`, `search_arxiv` during `arXiv` `403` cooldown), while keeping `PubMed`/`OpenAIRE`/`DataCite` callable when explicitly requested (`!dataset`, `search_papers`).
    *   `news`: **`0` AI calls on passive topic browsing**; on explicit `?q=` queries, 1 slot led by **TinyFish** (`domain_type: 'news'`) -> `Exa` (`news`) -> `Keenable`; localized Google News RSS (`<source url>` domain attribution + bounded hybrid `Fbv4je` decode `<= 6` items into persistent URL cache), Bing/DDG News, region-driven wire packs, Substack `top/search` (`browserFetch`), and custom RSS / Outline Processor Markup Language (OPML) feeds.
    *   `images` & `videos`: `images` uses `Openverse` + `Wikimedia` + optional DDG `i.js` (DuckDuckGo internal image endpoint) with tab-only AI led by **Firecrawl** (`sources: ['images']`) -> `Parallel` -> keyed `Jina`; `videos` uses `YouTube` + `Internet Archive` + optional DDG `v.js` with `0` AI calls.
    *   `reader`: Preserve the existing subscription paywall short-circuit (`lib/reader-service.ts:786-807`), share global keyless cooldowns across `lib/reader-service.ts` and `app/api/answer/route.ts`, and use failure-aware routing led by **Jina `r.jina.ai`** (`20 req/min` dedicated bucket) so Cloudflare/JS SPAs skip `Keenable` and go straight from `r.jina.ai` to `Firecrawl /v2/scrape`.
*   **Expose a single declarative `SearchProfile` (`~/.pharol/config.json`)**: Separate non-secret routing, fallback chains, strategy (`keyless-first`/`keyed-first`/`keyless-only`/`keyed-only`), selection mode (`priority`/`weighted-rotation`/`round-robin`), region/feed settings, and calibrated 4-mode Reciprocal Rank Fusion (RRF) (`rrf`, `consensus`, `weighted`, `recency`) from secret API keys, with live editing across Web UI **Settings** (`/api/config`), CLI (`pharol config` and per-search flags), and MCP parameters. Retire persistent browser `localStorage` `'searx_active_engines'` / `'searx_active_engines_v'` so `~/.pharol/config.json` is the single persistent authority.
*   **Consolidate provider metadata and package pure-TS core modules**: Centralize descriptors in `lib/providers/manifest.ts`, keep `lib/providers/*` and `lib/search/*` free of Next.js/React imports, delete Google Web, Bing Web, FreeSerp, DDG Instant, and legacy `firecrawl-dev` (legacy Firecrawl code-search ID), migrate browser `localStorage` (one-time cleanup of legacy keys), and fix `scripts/stage-cli.cjs` recursive staging.

## Non-Goals

*   **Porting the search core to Go**: Deferred optimization; keep pure TypeScript module boundaries (zero Next.js/React imports, no direct `process.env` reads in adapters) ready, and avoid lookaround regexes in new `lib/providers/*` and `lib/search/*` modules where practical (Go's standard RE2 engine forbids lookarounds), while leaving existing regexes in [lib/news-service.ts](../../lib/news-service.ts) untouched.
*   **Headless browser scraping (Chromium / Playwright / Puppeteer)**: Explicitly excluded; `Mojeek` and CAPTCHA-gated HTML scrapers stay excluded rather than adding browser runtime dependencies.
*   **Rewriting Portuguese sports-filter rules or `bing-news-index` family semantics**: Preserves existing invariants governed by [AGENTS.md](../../AGENTS.md) inside [lib/news-service.ts](../../lib/news-service.ts) and [lib/search-engine.ts](../../lib/search-engine.ts): positive disambiguation in `buildUpstreamNewsQuery` (chaining `-term` exclusions collapses Bing News RSS to 0–1 items), `classifySportsNewsItem`, `matchesWholeWord` (whole-word matching so `porto` does not match `desporto`), and grouping `duckduckgo-news` + `bing-news` under `bing-news-index` (while refactoring hardcoded `pt-PT` feeds into `REGIONAL_WIRE_PACKS`).
*   **Implementing every third-party keyed API in Phase 1**: Brave Search, Serper, Octen, and The Guardian Open Platform are enabled via the pluggable `manifest.ts` contract (1 adapter file + 1 manifest entry), with TinyFish and Jina Search delivered as the Tier 2 reference adapters. `CORE_API_KEY` (`CORE`), `openDeepWikiUrl`, and [third_party/paper-search](../../third_party/paper-search/NOTICE.md) remain preserved without expanding CORE into default `science`.
*   **Building dedicated UI views or new MCP tools for specialty provider endpoints**: Exa `agent_run` / `company` / `people` / `financial report`, You.com `you-discover` / `you-research` / `you-finance`, and Firecrawl `crawl`/`map` are out of scope for Phase 1 UI/MCP surfaces.

## Open Questions

None.

## Critical User Journeys (CUJs)

### CUJ 1: Zero-Key Normal Search (`'all'`) Across Web UI, CLI, and MCP

*   **Given**: A fresh Pharol installation with zero API keys configured and default `SearchProfile`.
*   **When**: The user runs a general web query (`"sqlite wal mode concurrency pitfalls"`) from Web UI, `pharol search`, or MCP `web_search`.
*   **Then**: Pharol runs the 5 logical slots (`Wikipedia` + optional entity `Wikidata`, paced `DuckDuckGo` via `browserFetch`, `Marginalia v2`, `1` priority-ordered Tier 1 keyless AI slot led by `Keenable`, and lightweight RSS news highlights without eager `Fbv4je` decode), skips `codeTask()` unless `searchIntent.isCode` is true, serves all 12 raw AI hits on `page=1` while native `DuckDuckGo` `vqd` + `Marginalia` paginate `page > 1`, fuses results via calibrated RRF (`k=60`), and respects the `4,500 ms` per-slot deadline.

### CUJ 2: Tier 1 Keyless Failover & Tier 2 Free-Tier Key Preservation

*   **Given**: The user has saved free-tier API keys for `Keenable`, `Tavily`, and `Jina` in Settings / `.env`, with strategy set to default `keyless-first`.
*   **When**: The user runs normal `'all'` searches, and `Keenable` keyless returns HTTP `429` (or `DuckDuckGo` returns HTTP `202`).
*   **Then**: Pharol marks only `keenable:keyless` in cooldown (leaving `keenable:keyed:<hash>` untouched), fails over within the same slot to `Tavily REST` keyless (and expands to a 2nd AI slot with `You.com` keyless when DDG hits HTTP `202`), reaches Tier 2 keyed overflow if all Tier 1 peers fail fast before `slotDeadlineMs`, never spends saved user keys while healthy Tier 1 peers remain, and caches results under `'keyless'` vs `'keyed:' + categoryKeyHash` provenance partitions so repeat queries hit cache instead of burning credits.

### CUJ 3: Vertical Queries Without Cross-Tab Quota Cannibalization (`code`, `science`, `news`)

*   **Given**: A zero-key or free-key Pharol instance where the user switches between `code`, `science`, and `news` tabs.
*   **When**: The user searches a Rust question on `code`, an academic topic on `science`, browses `news` topics, and then submits an explicit `?q=` query on `news`.
*   **Then**:
    *   `code` runs signal-gated native sources (`GitHub`, `Stack Overflow`, `grep.app` via `browserFetch`, `Context7`, `Crates.io` only) and `Parallel` keyless as primary AI—skipping `npm`/`PyPI`/`MDN` and keeping Exa's `150/day` quota intact.
    *   `science` runs 4 core open APIs (`OpenAlex`, `Europe PMC`, `CrossRef`, `arXiv` with `403` cooldown handling) plus `Exa` (`publication`/`pdf`) as its dedicated primary AI engine, auto-rolling `OpenAlex` to a configured free key only when `x-ratelimit-remaining-usd` drops below call cost.
    *   `news` topic browsing spends `0` AI calls, loads region-appropriate direct open wires + localized Google News RSS (extracting `<source url>` for instant filtering/dedup and bounded hybrid `Fbv4je` decode of top `6` unique items) + Bing/DDG News + Substack `top/search`, and an explicit `?q=` news search spends `1` AI slot on `TinyFish` (`domain_type: 'news'`) rather than Exa or Firecrawl.

### CUJ 4: Failure-Aware Reading of Cloudflare / Heavy-JS Articles

*   **Given**: A user opens an article in Pharol Reader (including an undecoded Google News link or a Cloudflare-protected SPA, or a subscription-paywalled publisher).
*   **When**: `lib/reader-service.ts` resolves the target URL and fetches raw HTML.
*   **Then**: Subscription-paywalled domains short-circuit immediately without burning external extractors (`lib/reader-service.ts:786-807`). Non-paywalled `news.google.com/articles/...` links unwrap via `decodeGoogleNewsUrl`. If raw HTTP fails with Cloudflare `403`/`503` (`cf-mitigated` / challenge markers) or an empty `<noscript>` / `<350`-char JS shell (checked before `extractFromHtml` strips `<noscript>`), `reader-service.ts` skips `Keenable`, routes through `Jina r.jina.ai` (`20 req/min` dedicated bucket) -> `Firecrawl REST /v2/scrape`, and shares keyless cooldown state with search and `app/api/answer/route.ts`.

### CUJ 5: Runtime Policy Editing Across Web UI Settings and CLI

*   **Given**: A user wants to swap `categories.news.aiPool.tier1Chain` to put `exa` ahead of `tinyfish`, switch result fusion from `rrf` to `consensus`, and add a custom Substack RSS feed.
*   **When**: The user makes the edits in the Web UI **Settings** modal (`PUT /api/config`) or runs `pharol config set` (or passes ephemeral flags like `pharol search "..." --fusion consensus --tier1 exa,tinyfish`).
*   **Then**: Persistent edits write atomically to `~/.pharol/config.json` without modifying secret API keys or adding to the `<2,500`-byte encrypted cookie, and take effect immediately across Web UI, CLI, and MCP without restarting. Unknown engine IDs are stripped safely on disk loads and rollbacks, while ephemeral per-request flags override saved policy for a single query.

## Technical Plan (Architecture)

### 1. System Topology & Data Flow

All four client surfaces (`Web UI`, `CLI`, `MCP`, and future mobile backend) execute a single pure-TypeScript core (`lib/providers/*` and `lib/search/*`) containing zero Next.js or React imports. Runtime routing and ranking policy is loaded from `SearchProfile` (`~/.pharol/config.json`) while persisted secret API keys remain isolated in `ProviderContext` (`.env` / OS env / `<2,500`-byte encrypted `HttpOnly` cookie, alongside transient per-request headers in `USER_PROVIDER_HEADER_MAP`).

```mermaid
flowchart TD
    subgraph S["1. Entry Surfaces"]
        UI["Web UI<br/>(/api/search, /api/news,<br/>/api/reader, /api/config)"]
        CLI["CLI<br/>(pharol search / pharol config)"]
        MCP["MCP Server<br/>(lib/mcp-tools.ts)"]
        MOB["Future Mobile Backend"]
    end

    subgraph P["2. Policy, Manifest & Secrets"]
        PROF["SearchProfile Loader<br/>(DEFAULT -> config.json -> flags)"]
        SEC["Secret Store & Headers<br/>(env / cookie <2,500B / req headers)"]
        MAN["Provider Manifest<br/>(lib/providers/manifest.ts)"]
    end

    subgraph R["3. Pure-TS Search Runtime (lib/search/)"]
        INT["Intent, Language & Region Router"]
        CACHE["Tiered Cache<br/>(keyless vs keyed:categoryKeyHash)"]
        CD["Split Cooldown Ledger (globalThis)<br/>(provider:keyless vs provider:keyed:hash)"]
        PACE["Slot Deadline (4.5s) & Pacers<br/>(DDG 20 RPM, Exa <=2 QPS, Parallel >=1.5s)"]
    end

    subgraph C["4. Category Pipelines (1-to-1 Primary AI)"]
        ALL["all (5 logical slots)<br/>Wiki + DDG + Marginalia v2 + RSS Strip<br/>+ AI [Primary: Keenable -> Tavily / You]"]
        CODE["code (signal-gated)<br/>GitHub + Stack Overflow + grep.app + Context7<br/>+ AI [Primary: Parallel -> Exa -> Keenable]"]
        SCI["science (4 core open)<br/>OpenAlex + Europe PMC + CrossRef + arXiv<br/>+ AI [Primary: Exa -> Keenable -> Parallel]<br/>+ Jina Keyed (SSRN/PDF)"]
        NEWS["news (0 AI on browse)<br/>Google RSS (Fbv4je) + Bing/DDG + Wires<br/>+ Substack + ?q= AI [TinyFish -> Exa -> Keenable]"]
        MEDIA["images & videos<br/>Openverse + Wikimedia + YouTube + Archive<br/>+ Images AI [Firecrawl -> Parallel] + Jina Keyed"]
        READ["reader<br/>Paywall Short-Circuit -> Native -> Direct HTTP<br/>Path A: Jina -> Keenable -> Firecrawl<br/>Path B (CF/JS): Jina -> Firecrawl"]
    end

    FUS["5. Calibrated 4-Mode Fusion Engine<br/>(rrf k=60 | consensus | weighted | recency)"]

    UI --> PROF
    CLI --> PROF
    MCP --> PROF
    MOB --> PROF
    UI --> SEC
    CLI --> SEC
    MCP --> SEC
    MOB --> SEC

    UI --> READ
    CLI --> READ
    MCP --> READ

    PROF --> R
    SEC --> R
    MAN --> R
    INT --> CACHE --> CD --> PACE

    PACE --> ALL
    PACE --> CODE
    PACE --> SCI
    PACE --> NEWS
    PACE --> MEDIA
    CD -.->|"shared keyless cooldowns"| READ

    ALL --> FUS
    CODE --> FUS
    SCI --> FUS
    NEWS --> FUS
    MEDIA --> FUS
```

### 2. Single-Source Provider Manifest & Pure-TS Core Boundaries

To eliminate 10-file metadata duplication across Pharol, all provider descriptors live in a single browser-safe module: **`lib/providers/manifest.ts`** (zero Next.js, React, or `node:*` imports).

*   **Manifest Contract (`ProviderSpec`)**: Declares `id` (canonical IDs: `duckduckgo`, `wikipedia`, `marginalia`, `keenable`, `tavily`, `parallel`, `exa`, `tinyfish`, `you`, `firecrawl`, `jina-reader`, `jina-search`, `github`, `stackoverflow`, `grep-app`, `context7`, `deepwiki`, `gitmcp`, `npm`, `crates`, `pypi`, `mdn`, `hackernews`, `openalex`, `europepmc`, `crossref`, `arxiv`, `semanticscholar`, `inspire`, `hal`, `pubmed`, `openaire`, `datacite`, `core`, `google-news`, `bing-news`, `duckduckgo-news`, `substack`, `openverse`, `wikimedia`, `youtube`, `internet-archive`), `label`, `kind`, `categories[]`, `envKey`, `userConfigField`, `headerName`, `supportsKeyless`, `supportsKeyed`, `engineFamily` (e.g., `bing-news-index` shared by `bing-news` and `duckduckgo-news`), `defaultWeight`, `tier2AllowanceRank`, and `rateMeta`.
*   **Additional Key Headers & Credential Deduplication**: Registers `marginaliaApiKey` (`x-pharol-marginalia-key`), `youApiKey` (`x-pharol-you-key`), and `jinaApiKey` (`x-pharol-jina-key`) alongside all existing `UserProviderConfig` fields; binds `openDeepWikiUrl` (`x-pharol-opendeepwiki-url`, `envKey: undefined`) to `deepwiki`; and deduplicates derived `userConfigField` lists (`USER_PROVIDER_HEADER_MAP`, `KeysQuotasTab`) so `jina-reader` and `jina-search` collapse into one `jinaApiKey` entry (with `capabilities.envKeysActive.jina` derived from `JINA_API_KEY`).
*   **Consumers**: `lib/provider-config.ts`, `lib/user-provider-headers.ts`, `app/api/capabilities/route.ts`, `app/api/providers/route.ts`, [components/PrivacyModal.tsx](../../components/PrivacyModal.tsx), `components/AdvancedSearchPanel.tsx`, `lib/local-storage.ts`, `lib/mcp-tools.ts`, and `lib/cli.ts` all derive provider lists from `manifest.ts`. Adding a pluggable free-tier key provider (`Brave`, `Serper`, `Octen`, `The Guardian`) requires **one adapter file + one manifest entry**.
*   **Adapter Architecture (`lib/providers/{web,ai,news}/*`)**:
    *   Each provider module exposes a clean async entry point `run(query, ctx): Promise<ProviderOutcome>` (replacing multi-step `buildRequest`/`parseResponse` protocol boilerplate while keeping pure boundaries: zero Next.js/React imports and zero direct `process.env` reads; all keys/transports come via `AdapterExecutionContext`).
    *   Web providers requiring TLS fingerprint impersonation (`duckduckgo`, `grep-app`, `substack`) call existing `browserFetch(..., 'firefox144')` in [`lib/browser-transport.ts`](../../lib/browser-transport.ts) so `PHAROL_WEB_TRANSPORT=fetch` stays honored in automated tests.
    *   **DuckDuckGo isolation**: `lib/providers/web/duckduckgo.ts` isolates the `AGPL-3.0-or-later` adapter (updating [`third_party/searxng/NOTICE.md`](../../third_party/searxng/NOTICE.md)), while `extractBingTargetUrl` remains in [`lib/search-engine.ts:351`](../../lib/search-engine.ts#L351) for Bing News RSS and `lib/reader-service.ts`.

### 3. Two-Tier Keyless-First Scheduler, Cooldown Ledger & Pacers (`lib/search/runtime.ts` + `lib/server-cache.ts`)

1.  **Consolidated Split Cooldown Ledger (`globalThis` Singleton in `lib/server-cache.ts`)**:
    *   Unifies existing `engineCooldownUntil` in [`lib/server-cache.ts`](../../lib/server-cache.ts) and [`lib/openalex.ts`](../../lib/openalex.ts) `limits` into one `CooldownLedger` anchored on `globalThis` (so Next.js route chunks share one instance, and `clearSearchCache()` resets all cooldowns, pacers, and Parallel sessions between tests).
    *   Keyless cooldowns use `${providerId}:keyless` (shared across `'all'`, verticals, `reader-service.ts`, and `app/api/answer/route.ts`). Keyed cooldowns use `${providerId}:keyed:${sha256Prefix12(apiKey)}` inside a `256`-entry LRU.
    *   **Verified Classifiers & Default Cooldown TTLs**:
        *   **DuckDuckGo**: HTTP `202` or body matching `.anomaly-modal` / `#challenge-form` -> `cooldown` (`10 min`), plus 1 automatic `GET https://html.duckduckgo.com/html/?q=...` retry on `POST` `303`/`202`.
        *   **Tavily**: Keyless always uses REST (`https://api.tavily.com/{search,extract}` with `X-Tavily-Access-Mode: keyless`). HTTP `200` JSON `code` matching `monthly_cap_reached*` -> `cooldown` (`6 hr`); `unsupported_endpoint` -> `unsupported`.
        *   **You.com**: Keyless uses `https://api.you.com/mcp/free`; parse via `parseMcpJsonRpcEnvelope` (`lib/providers/http.ts`, re-exported by `lib/search-engine.ts`) so HTTP `200` with `isError: true` classifies as `cooldown` (`5 min`).
        *   **Exa**: Keyless URL pinned strictly to `https://mcp.exa.ai/mcp?tools=web_search_exa,web_fetch_exa,web_search_advanced_exa` (never including auth-only `agent_run`/`deep_*`, which fails the entire endpoint with HTTP `401`). HTTP `429` -> `cooldown` (`5 min`).
        *   **OpenAlex**: Requires explicit finite non-null numeric check on `x-ratelimit-remaining-usd` (`raw !== null && Number.isFinite(val) && val < minCallCostUsd`, default `$0.001`) or HTTP `429` -> marks `openalex:keyless` cooling down until next UTC midnight and auto-rolls to `OPENALEX_API_KEY`. (`openAlexGet('rate-limit', ...)` status checks remain keyed.)
        *   **arXiv**: HTTP `403` or `429` -> `cooldown` (`15 min`), letting `OpenAlex` (and Tier 2 keyed Jina `search_arxiv`) cover preprints automatically.
        *   **Standard HTTP**: `401`/`403` -> `auth_required` (or `cooldown` `15 min` for arXiv); `402`/`429` -> `cooldown` (`5 min` default); `5xx` -> `cooldown` (`2 min`).
2.  **Global Pacers & Single-Flight Session Pool**:
    *   **DuckDuckGo**: `20 RPM` token bucket (`minSpacingMs = 1500`) + per-query `vqd` cache for `page > 1`.
    *   **Exa**: `<= 2 QPS` token bucket (staying below Exa's `3 QPS` ceiling).
    *   **Parallel**: In-memory `Mcp-Session-Id` store with single-flight `initialize` lock and `>= 1,500 ms` minimum spacing shared across `initialize` and `tools/call`. On HTTP `404` or session-expired JSON-RPC error, clears session and retries at most `1` time when remaining `slotDeadlineMs >= 1,500 ms`.
    *   Pacer waits are bounded by `maxPacerWaitMs = 1500`; if queued delay exceeds remaining deadline or cap, fail over immediately to the next unpaced peer in the chain.
3.  **Slot Execution Policy & 2-Slot Expansion**:
    *   Each AI slot obeys `slotDeadlineMs = 4500`. Under `strategy: 'keyless-first'`, it attempts up to `2` fast-failover calls across Tier 1 (`cooldown`, `auth_required`, `unsupported`, or HTTP `5xx` while remaining deadline `>= 1,200 ms`) plus up to `1` Tier 2 overflow attempt when zero Tier 1 candidates remain healthy (`tier2Chain` ordered by free monthly allowance: `keenable` 100k/mo -> `jina-search` 10M tokens with `X-Respond-With: no-content` -> `tavily` 1k/mo -> `firecrawl` 500–1k/mo -> `exa` -> `you` -> `parallel` -> `tinyfish` -> pluggable keys). It never chains after a full timeout.
    *   On `'all'`, Slot 4 (`categories.all.aiPool`) dispatches `1` active AI provider (`Keenable` first under `selectionMode: 'priority'`). When DuckDuckGo is already cooling down at `t = 0`, Pharol expands to `2` AI slots immediately (`Keenable` + `coreFailureSubstitute: 'you'`). If DuckDuckGo fails or returns `< 3` hits mid-flight, a 2nd slot (`'you'`) dispatches only if remaining query budget `>= 1,500 ms`.
4.  **Tier-Partitioned Response Cache (`lib/server-cache.ts`)**:
    *   Replaces the `!hasUserOverrides` bypass in `lib/server-search.ts:236,311,2825`.
    *   Cache key includes `(normalizedQuery, category, region, timeRange, page, includeConceptOverview, effectiveProfileHash, effectiveTier)`.
    *   On lookup under `keyless-first`, probes `'keyless'` first when Tier 1 peers are uncooled, falling back to category-scoped `'keyed:' + categoryKeyHash`. On write, assigns `effectiveTier` from actual execution provenance (`outcomes.some(o => o.tier === 'keyed') ? 'keyed:' + categoryKeyHash : 'keyless'`) so keyed results never leak into shared `'keyless'` entries.
    *   Each active AI slot fetches `AI_PAGE1_FETCH_COUNT = 12` hits directly on `page = 1` (flat per-call cost), while `page > 1` paginates native `DuckDuckGo` (`vqd`) and `Marginalia` without secondary pagination caches.

### 4. Category Pipelines (1-to-1 Primary AI Isolation)

| Category | Core Native / Open Index Layer | Primary Keyless AI Engine | Tier 1 Failover Chain | Tier 2 Keyed Unlocks / Overflow |
| :--- | :--- | :--- | :--- | :--- |
| **`all`** | Wikipedia + optional Wikidata, paced DDG (`browserFetch`), Marginalia v2 (`api2.marginalia-search.com`, `public` QPM -> personal key), Bing + Google News RSS strip (`0` Fbv4je decodes) | **Keenable** (`search_web_pages`, `275 ms`, `1k/hr`) — `selectionMode: 'priority'` | `Tavily REST` -> `You.com` (also `t=0` DDG-down 2nd slot) | `Keenable` (100k/mo) -> `Jina` (`10M tokens`, `X-Respond-With: no-content`) -> `Tavily` -> `Firecrawl` -> `Exa` -> `You` -> `Parallel` -> `TinyFish` -> pluggable keys |
| **`code`** | Always-on (4): `GitHub`, `Stack Overflow`, `grep.app` (`browserFetch`), `Context7`. Signal-gated (0–2): `Crates.io` (Rust), `npm` (JS/TS), `PyPI` (Python), `MDN` (Web/CSS/HTTP), `DeepWiki` (`<= 2` probes on `code` tab or `owner/repo`, `1` in `'all'` strip), `HN` (`code` tab only). `GitMCP` = 0-call card link. | **Parallel** (`search.parallel.ai/mcp`, `>= 1.5s` + `Mcp-Session-Id`) | `Exa` (`web_search_exa` / `category: 'github'`, `<= 2 QPS`) -> `Keenable` (`docs.rs`) | Keyed `Parallel` / `Exa` / `Keenable` + `GITHUB_TOKEN` (5k/hr) + `CONTEXT7_API_KEY` |
| **`science`** | Core (4): `OpenAlex` (`100/day` keyless -> `1,000/day` free key via remaining-USD), `Europe PMC` (`412 ms`), `CrossRef`, `arXiv` (`403`/`429` cooldown). Gated: `Semantic Scholar` (failover or CS/AI), `INSPIRE-HEP` (physics), `HAL` (`fr-FR`/opt-in). Explicit-only (`!dataset` / `search_papers`): `PubMed`, `OpenAIRE`, `DataCite`. | **Exa** (`web_search_advanced_exa` `category: 'publication' \| 'pdf'`, dedicated `150/day`, `<= 2 QPS`) | `Keenable` -> `Parallel` | `Jina` keyed (`search_ssrn` + `extract_pdf`, `X-Respond-With: no-content` on search calls only; `search_arxiv` ONLY during native `arXiv` `403` cooldown) + `OPENALEX_API_KEY` / `SEMANTIC_SCHOLAR_API_KEY` / `CORE_API_KEY` |
| **`news`** | **0 AI on passive browsing.** Localized Google News RSS (`<source url>` logical domain + bounded hybrid `Fbv4je` decode), Bing News RSS + DDG News (`bing-news-index` family), `REGIONAL_WIRE_PACKS[region]` (`Settings -> query hint -> Accept-Language/locale -> global`) + global wires (`BBC`, `NPR`, `Guardian`, `Ars`, `DW`, `Al Jazeera`, `France 24`, `Politico EU`, `The Conversation`, `Rest of World`) + topic-gated `HN Algolia`/`Lobste.rs`/`Spaceflight News v4` + Substack `top/search` (`type === 'post'` via `browserFetch`) + user `customFeeds` / OPML. | **TinyFish** (`domain_type: 'news'`, `1.7s`, `?q=` explicit queries ONLY) | `Exa` (`category: 'news'` + `startPublishedDate`) -> `Keenable` (`299 ms`) | Keyed `TinyFish` / `Exa` / `Keenable` + pluggable `The Guardian` free key |
| **`images`** | `Openverse`, `Wikimedia Commons`, optional `DDG i.js` | **Firecrawl** (`sources: ['images']`, `images` tab when AI enabled) | `Parallel` (`image_search`, `>= 1.5s`) | `Jina` keyed (`search_images`) |
| **`videos`** | `YouTube`, `Internet Archive`, optional `DDG v.js` | None (`0` AI quota) | None | None |
| **`reader`** | Native APIs (`Wikipedia`, `arXiv`, `GitHub`, `DeepWiki`, Direct Media) -> Direct HTTP + Cheerio -> Paywall short-circuit (`detectedAccess === 'subscription'` on `200`/`403`) -> Raw HTML CF/SPA classifier. | **Jina Reader** (`r.jina.ai`, `20 req/min` dedicated bucket) | Path A: `['jina-reader', 'keenable', 'firecrawl', 'tavily', 'parallel', 'exa', 'you']`<br>Path B (CF `403`/`503` or `<noscript>`/`<350` chars): `['jina-reader', 'firecrawl', 'tavily', 'parallel', 'exa', 'you']` | Keyed `Jina` (`500 RPM`, `Bearer <jinaApiKey>`) -> `Firecrawl` -> `Keenable` -> `Tavily` / `Exa` / `You` / `Parallel` |

#### Google News RSS `Fbv4je` Hybrid Decoder (`lib/providers/news/gnews-decoder.ts`)

1.  Fetch localized Google News RSS (`hl`, `gl`, `ceid` from `resolveRegionProfile`).
2.  Parse `<source url="https://publisher.com">` into `publisherUrl` / `sourceDomain` on every item **at zero extra HTTP cost** and pass that logical publisher domain to pre-decode dedup, `classifySportsNewsItem`, `classifySourceAccess`, regional domain boost, and hostname diversity dampening—ensuring undecoded items never collapse into `news.google.com`.
3.  Check `~/.pharol/gnews-url-cache.json` (`GNewsUrlCache`) for cached `token -> originalUrl` hits.
4.  For up to `MAX_HYBRID_GNEWS_DECODES = 6` uncached unique items (`news` vertical only; skipped on `'all'` strip), run bounded decoding (concurrency `<= 3`, `2,000 ms` per-item timeout, `2,500 ms` total batch deadline, `15 min` circuit-breaker cooldown on `consent.google.com` / HTTP `429` / parse failure): `GET news.google.com/articles/<token>` (`data-n-a-sg`, `data-n-a-ts`) -> `POST /_/DotsSplashUi/data/batchexecute` (`Fbv4je`). Flush resolved mappings in **one** batched write per news fetch, and export `decodeGoogleNewsUrl(url)` for on-demand decoding in `lib/reader-service.ts`.

### 5. Declarative `SearchProfile`, Atomic JSON Persistence & Calibrated 4-Mode Fusion

#### Policy Schema (`lib/search/profile-schema.ts` + `lib/search/profile.ts`)

`profile-schema.ts` stays 100% browser-safe (zero `node:*` imports) while `profile.ts` wraps Node filesystem I/O:

```ts
export type ExecutionStrategy = 'keyless-first' | 'keyed-first' | 'keyless-only' | 'keyed-only';
export type SelectionMode = 'priority' | 'weighted-rotation' | 'round-robin';
export type FusionMethod = 'rrf' | 'consensus' | 'weighted' | 'recency';

export interface AiPoolConfig {
  slots: number;                    // 1 default on 'all'
  expandOnCoreFailure: boolean;     // true -> 2 slots when DDG cools down or <3 hits
  coreFailureSubstitute?: string;   // 'you' default for DDG cooldown expansion
  paginationFallback?: string;      // optional 'tinyfish' when page > 1 AI override requested
  strategy: ExecutionStrategy;      // 'keyless-first' default
  selectionMode: SelectionMode;     // 'priority' default
  tier1Chain: string[];             // ordered keyless engine IDs
  tier2Chain: string[];             // ordered keyed overflow IDs
  slotDeadlineMs: number;           // 4500 default
  maxTier1Attempts: number;         // 2 fast-failover attempts in Tier 1
  maxTier2Attempts: number;         // 1 overflow attempt in Tier 2
}

export interface SearchProfile {
  version: 1;
  categories: Record<'all' | 'code' | 'science' | 'news' | 'images' | 'videos', {
    activeEngines: string[];
    aiPool?: AiPoolConfig;
    intentGating?: boolean;         // gate code/science strips on 'all'
    signalGating?: boolean;         // language/discipline gating on code/science
  }>;
  reader: {
    strategy: ExecutionStrategy;
    standardChain: string[];        // ['jina-reader', 'keenable', 'firecrawl', 'tavily', 'parallel', 'exa', 'you']
    jsCloudflareChain: string[];    // ['jina-reader', 'firecrawl', 'tavily', 'parallel', 'exa', 'you']
    tier2Chain: string[];           // ['jina-reader', 'firecrawl', 'keenable', 'tavily', 'exa', 'you', 'parallel']
  };
  news: {
    region: SearchRegion;           // 'auto' | 'global' | 'pt-PT' | 'pt-BR' | 'en-US' | 'en-GB' | 'es-ES' | 'fr-FR' | 'de-DE'
    googleNewsDecode: 'hybrid' | 'lazy-only' | 'off';
    maxGoogleNewsDecodes: number;   // 6 default
    substackSearch: boolean;
    runOnEmptyQuery: boolean;       // false default (0 AI on browsing)
    customFeeds: Array<{ name: string; url: string; topic?: string; enabled: boolean }>;
  };
  fusion: {
    method: FusionMethod;           // 'rrf' default
    rrfK: number;                   // 60 default
    engineWeights: Record<string, number>;
    engineFamilies: Record<string, string>; // e.g. 'bing-news' & 'duckduckgo-news' -> 'bing-news-index'
  };
}
```

#### Persistence & Concurrency (`lib/search/storage.ts`)

*   **Two Atomic JSON Files**: `~/.pharol/config.json` (`PHAROL_CONFIG_PATH`) and `~/.pharol/gnews-url-cache.json` (in `PHAROL_DATA_DIR`). Directories created with `mode: 0o700` on POSIX; files written with `mode: 0o600`.
*   **Atomic Write Queue**: Serialize writes per path via an in-process promise queue -> write `<target>.<pid>.<rand>.tmp` -> `fsync` -> `rename` with 3 retries at `25 ms / 50 ms / 100 ms` backoff on Windows `EPERM`/`EBUSY`, always cleaning up `.tmp` in `try/finally`.
*   **Async Stat-Cached Reads**: Use `fs.promises.stat` comparing `(mtimeMs, size)` before reparsing JSON. `GNewsUrlCache` flushes **once** per news batch after `Promise.allSettled` (merging disk state if `mtimeMs`/`size` changed, bounded to `5,000` LRU entries).
*   **4-Level Resolution & Rollback Safety**: `DEFAULT_SEARCH_PROFILE` -> `~/.pharol/config.json` (permissive on load: strips unknown engine IDs/fields safely on rollback; rejects invalid engine IDs or invalid `customFeeds` strictly on explicit `PUT /api/config` / `pharol config set` writes) -> per-request overrides (`--engines`, `--fusion`, `--strategy`, `--tier1`, `--no-ai`, `--profile <preset|path>`) -> runtime cooldown filter.
*   **Credential Cookie Isolation (`lib/provider-credentials.ts`)**: `openProviders` uses `ignoreUnknown: true` so older releases tolerate newer cookie fields on rollback without wiping existing keys; policy data never enters the cookie, preserving the `2,500`-byte cap.

#### Calibrated 4-Mode Fusion Engine (`lib/search/fusion.ts`)

Refactors `deduplicateAndRank` in [lib/search-engine.ts](../../lib/search-engine.ts) so all four user-selectable modes stay properly scaled alongside existing additive boosts (`lexicalBoost` `0–3.4`, `recencyBoost` `-0.7..+2.6`, `regionBoost` `+1.4`, `citationBoost` `0–1.6`, `starBoost` `0–1.2`):

*   **`rrf` (default, `rrfK = 60`)**: Scaled family-deduplicated RRF: `baseScore = sum_over_unique_families(w_f × ((rrfK + 1) / (rrfK + rank_f)) × 2.5)`. At `w = 1.2` and `rank = 0`, `baseScore = 3.0`—matching Pharol's existing `12 / (pos + 4)` scale so rank signal stays commensurate with lexical/recency/region boosts instead of being drowned out by a `0.02` raw fraction. Takes the highest family contribution across engines sharing an `engineFamily` (preserving `bing-news-index`).
*   **`consensus`**: Family-deduplicated `baseScore` plus a `+1.5` bonus for each additional independent `engineFamily` matching the normalized URL.
*   **`weighted`**: Single strongest weighted source (`max_over_families(w_f × (1 - min(rank_f, 20) / 20)) × 3.0`) with zero multi-engine consensus bonus, maximizing authority weights set by the user.
*   **`recency`**: `baseScore + 2.5 × exp(-ageHours / 36)` over valid `publishedDate` timestamps (falling back to `baseScore` when undated).

### 6. HTTP API, Web UI Settings & CLI Surfaces

*   **New Policy API Route (`app/api/config/route.ts`)**:
    *   `GET /api/config`: Same-origin protected (`sameOrigin(req, false, { requireLoopbackFallback: true })`, `403` on fail) with `Cache-Control: private, no-store`; returns `{ profile, defaults, displayPath: '~/.pharol/config.json', liveCooldowns }` from `snapshotRedactedCooldowns()` where keyed cooldowns redact API key hashes (`{ providerId, tier, retryAt }`).
    *   `PUT /api/config`: Same-origin protected (`sameOrigin(req, true, { requireLoopbackFallback: true })`) with `Cache-Control: private, no-store`. Validates `Content-Type: application/json` (`415`), body size `<= 64 KB` (`413`), schema & known engine IDs + `news.customFeeds.length <= 25` via `validateFeedUrl` (`400`), writes `~/.pharol/config.json` atomically, returns `{ profile }`. Returns `403` on failed `sameOrigin`.
    *   `DELETE /api/config`: Same-origin protected (`sameOrigin(req, true, { requireLoopbackFallback: true })`, `403` otherwise) with `Cache-Control: private, no-store`; resets `~/.pharol/config.json` to `DEFAULT_SEARCH_PROFILE` and returns `{ profile: DEFAULT_SEARCH_PROFILE }`.
*   **Updated Capabilities & Answer Routes**:
    *   `app/api/capabilities/route.ts`: Builds `envKeysActive` dynamically from `lib/providers/manifest.ts`, explicitly preserves `gemini: Boolean(process.env.GEMINI_API_KEY)`, and adds `keylessStatus` from `snapshotKeylessStatus()` (safe public snapshot of active keyless cooldowns + OpenAlex remaining daily USD).
    *   `app/api/answer/route.ts`: Calls `requestProviderContext(req)` and routes its `:195` `r.jina.ai` fetches through `fetchJinaMarkdown` (`lib/providers/ai/jina.ts` + shared `CooldownLedger`).
*   **Web UI (`Settings` Modal — `optical-void-glass-ui` compliant)**:
    *   Top-right utility trigger remains **Settings** (`Settings` icon in `Navbar.tsx` per [AGENTS.md](../../AGENTS.md)).
    *   [components/PrivacyModal.tsx](../../components/PrivacyModal.tsx) preserves existing `'privacy'` (history, bookmarks, accent tone, purge data) and `'mcp'` (Hosted MCP endpoint, OpenSearch, 12 tool cards) tabs while expanding `ModalTab` to `'privacy' | 'keys' | 'engines' | 'fusion' | 'feeds' | 'mcp'` inside `OpticalGlassPane` (squircle radii, `Geist`/`Geist Mono`, clear `.optical-aperture` wells):
        *   **Keys & Quotas**: Manifest-driven API key inputs (`Marginalia`, `You.com`, `Jina`, etc.), live Tier 1 cooldown badges, and encrypted-cookie byte meter showing remaining space out of `2,500` bytes (directing multi-key setups to `.env`).
        *   **Engines & Fallback**: Per-category active engine toggles, reorderable Tier 1/Tier 2 chains, strategy & selection-mode selectors, and presets (`Balanced Default`, `Zero-AI Pure Web`, `Max Recall`).
        *   **Ranking & Fusion**: Fusion selector (`rrf`, `consensus`, `weighted`, `recency`), `rrfK`, engine weight sliders, and family-dedup editor.
        *   **Region & Feeds**: Region selector (`SearchRegion`), Google News decode mode (`hybrid`/`lazy-only`/`off`), Substack toggle, `customFeeds` editor, OPML import/export (`lib/search/opml.ts`), and profile JSON import/export/reset.
        *   **Privacy** and **MCP**: Preserved existing tabs wired to `app/page.tsx:93,767,808,831,841`.
    *   `lib/local-storage.ts` retires `'searx_active_engines'` / `'searx_active_engines_v'` as persistent engine storage via one-time cleanup of legacy keys (hydrating defaults from `SearchProfile`). `app/page.tsx` removes default `?engines=` forwarding at all three call sites (`:222-225`, `:335-338`, `:382-385`), passes `?engines=` only for active ephemeral overrides, and adds `keenable`, `tavily`, `you` to `:278` early-answer checks.
*   **CLI (`lib/cli.ts` + `scripts/stage-cli.cjs`)**:
    *   Adds `pharol config {show, set <dot.path> <value>, edit, export, import <file>, reset}` (`edit` opens `$VISUAL || $EDITOR || (win32 ? 'notepad' : 'vi')` on a temp copy of `resolveConfigPath()` and validates via `validateProfileForWrite` before saving) and per-search flags (`--engines`, `--fusion`, `--strategy`, `--tier1`, `--no-ai`, `--profile <preset|path>`).
    *   Updates [`scripts/stage-cli.cjs`](../../scripts/stage-cli.cjs) to wipe `packages/cli/source`, recursively stage `lib/providers/` and `lib/search/` (excluding `*.test.ts`), and stage a strict CLI-safe allowlist of root `lib/*.ts` files (including `news-service.ts`, excluding UI/web-only `utils.ts`, `local-storage.ts`, `provider-credentials.ts`, `user-provider-headers.ts`, `mcp-tools.ts`, `paper-tools.ts`).

## Alternatives Considered

### Alternative A: Share Exa as Primary AI Across `code`, `science`, and `news` (or Keep Exa in `'all'` Rotation)

*   **Pros**: Exa achieved the highest unique-URL rate (`63%`) and offers native `github`, `publication`, `pdf`, and `news` categories via `web_search_advanced_exa`.
*   **Cons**: All three specialty verticals compete for the exact same `150 calls/day` keyless bucket and `3 QPS` ceiling (4 concurrent calls tripped HTTP `429` in live probing), creating a single-provider bottleneck across tabs.
*   **Reason for Rejection**: Every search category must own a distinct primary keyless AI engine so verticals do not cannibalize each other's rate-limit buckets. Reserving Exa as primary for `science` (`publication`/`pdf`, where no other keyless provider has native academic neural filters) while assigning `Parallel` to `code` and `TinyFish` to `news` isolates every primary quota while keeping Exa available as failover.

### Alternative B: Cut the AI Pool to 2–3 Providers and Revert to Keyed-First

*   **Pros**: Fewer provider adapters to maintain and higher per-provider RPS when paid or free API keys are present.
*   **Cons**: Burns finite free-tier monthly keys immediately (e.g., Tavily `1,000/mo`, Firecrawl `500–1,000/mo`) while keyless per-IP capacity (`Keenable` `1,000 req/hr`, `Exa` `150/day`, `You.com` `100/day`, `Jina r.jina.ai` `20 RPM`) sits unused, and degrades the zero-key experience.
*   **Reason for Rejection**: Contradicts Pharol's governing objective of maximizing zero-setup keyless capacity (Tier 1) before drawing down user free-tier keys (Tier 2).

### Alternative C: Keep Firecrawl in Front-Line `'all'` and `news` Search

*   **Pros**: Firecrawl supports `web`, `news`, and `images` keyless via both REST and MCP.
*   **Cons**: Live benchmarking measured `4,514 ms` average latency on web search (exceeding the `4,500 ms` slot deadline) and `100%` duplicate articles against TinyFish/Google News on `news`, burning Firecrawl's daily per-IP cap on duplicate results instead of heavy-JS/Cloudflare page reading.
*   **Reason for Rejection**: Firecrawl adds higher value when dedicated to `images` and Path B Cloudflare/JS `reader-service.ts` fallback (`/v2/scrape`) than on latency-sensitive text search.

### Alternative D: Use Tavily MCP (`mcp.tavily.com/mcp/`) Instead of Tavily REST (`api.tavily.com`) for Keyless

*   **Pros**: Keeps all AI providers on a uniform MCP JSON-RPC transport.
*   **Cons**: Live per-tool probing showed Tavily MCP returning HTTP `200` (`isError: false`) with JSON `{"code":"monthly_cap_reached_bonus_eligible"}` while Tavily REST (`X-Tavily-Access-Mode: keyless`) continued returning HTTP `200` search and extract results; MCP-only tools (`map`, `crawl`, `research`) are strictly key-only (`unsupported_endpoint`).
*   **Reason for Rejection**: REST provides active keyless capacity that MCP rejects, and requires no MCP session handshake overhead.

### Alternative E: Keep Static Reader Waterfall Order (`Jina -> Firecrawl -> Keenable` Without Cloudflare/JS Branching or Shared Cooldowns)

*   **Pros**: Single linear waterfall with no failure classification logic.
*   **Cons**: Runs Firecrawl ahead of Keenable even on plain thin-HTML pages (`lib/reader-service.ts:810-813`), sends Cloudflare-blocked / `<noscript>` SPA pages to `Keenable` when `Jina` cools down, fires Firecrawl/Keenable in keyed-first mode, and omits `Tavily`/`You`/`Parallel`/`Exa` overflow and shared `CooldownLedger` coordination with `app/api/answer/route.ts`.
*   **Reason for Rejection**: Failure-aware branching protects Firecrawl's daily cap on standard thin HTML while skipping useless plain-HTTP extractors (`Keenable`) on Cloudflare/JS SPAs, and keyless-first sharing preserves user keys across Search, Reader, and Answer synthesis.

### Alternative F: Keep All 12 `code` Engines Unconditional and All 11 `science` APIs in Default Fan-Out (Plus Keyed Jina `search_arxiv`)

*   **Pros**: Maximum raw source count on every query without intent or ecosystem classifiers.
*   **Cons**: Fires ~14 outbound calls across 12 `code` engines unconditionally—even on non-code `'all'` queries; hits irrelevant registries (`Crates.io`/`npm`/`PyPI`/`MDN`) on single-language queries; duplicates `Europe PMC` (`412 ms`) with slower 2-call `PubMed`; slows `science` with `OpenAIRE` (`2.7s`) and `264 KB` `DataCite`; and spends Jina free tokens on `search_arxiv` duplicating free native arXiv.
*   **Reason for Rejection**: Signal-gating `code` and trimming default `science` to 4 fast core APIs (`OpenAlex`, `Europe PMC`, `CrossRef`, `arXiv`) preserves recall at a fraction of latency and quota cost, reserving keyed Jina strictly for `search_ssrn`, `extract_pdf`, and `arXiv` `403`-cooldown fallback while keeping `PubMed`/`OpenAIRE`/`DataCite` callable via explicit `!dataset` or `search_papers`.

### Alternative G: Scrape Mojeek via HTTP (`impit`) or Add Headless Chromium

*   **Pros**: Adds an independent UK web index alongside DuckDuckGo and Marginalia.
*   **Cons**: Live probing with `impit` `firefox144` returned HTTP `200 <title>Captcha</title>`; adding headless Chromium/Playwright violates Pharol's lightweight local footprint and packaging constraints.
*   **Reason for Rejection**: Live probe confirmed Mojeek is CAPTCHA-gated and no headless browser runtime is permitted in Pharol.

### Alternative H: Persist Policy & Google News URL Cache in Append-Only NDJSON or Local SQLite WAL

*   **Pros**: Append-only NDJSON eliminates read-modify-write races on concurrent URL decoding; SQLite WAL provides full ACID transactions across Next.js workers, CLI, and MCP.
*   **Cons**: NDJSON adds compaction logic and crash-recovery line parsing; SQLite either requires a native C++ addon (`better-sqlite3`, complicating `pack:cli` on Windows/macOS/Linux) or drops Node 20 compatibility (`node:sqlite` requires Node 22.5+ and remains experimental).
*   **Reason for Rejection**: Two atomic JSON files (`~/.pharol/config.json` and `~/.pharol/gnews-url-cache.json`) with async `mtimeMs`+`size` invalidation keep Node `>=20` portability, direct `$EDITOR` editability, and zero native build dependencies, with rare cache write collisions self-healing on next decode.

### Alternative I: Default `'all'` AI-Slot `selectionMode` to `weighted-rotation` or `round-robin`

*   **Pros**: Exercises both Keenable and Tavily REST continuously across normal queries for broader single-query variety.
*   **Cons**: Routes 30–50% of normal queries to `1,290 ms` Tavily REST instead of `275 ms` Keenable and draws down Tavily's tighter undocumented per-IP keyless cap while Keenable still has `1,000 req/hr` headroom.
*   **Reason for Rejection**: Defaulting to `priority` keeps typical `'all'` AI latency near Keenable's `~275 ms` probe baseline during normal operation and reserves Tavily REST for cooldowns and 2-slot expansion, while keeping `weighted-rotation` and `round-robin` configurable in `SearchProfile`.

--------------------------------------------------------------------------------

## Non-Functional Requirements

*   **Security & Privacy**:
    *   **Secret isolation**: Persisted API keys stay exclusively in OS environment / `.env` or the AES-256-GCM encrypted `HttpOnly` `SameSite=Strict` cookie ([lib/provider-credentials.ts](../../lib/provider-credentials.ts), `<= 2,500` bytes). Transient per-request key headers (`USER_PROVIDER_HEADER_MAP`) are accepted in memory for the single request only and never written to disk or cookies. `~/.pharol/config.json` stores non-secret routing/fusion policy only (`mode: 0o600` on POSIX).
    *   **CSRF & SSRF protection**: `GET/PUT/DELETE /api/config` enforces `sameOrigin(req, requireOrigin, { requireLoopbackFallback: true })` (requiring `Origin` on `PUT`/`DELETE`, validating against an explicit loopback allowlist `localhost`, `127.0.0.1`, `[::1]` when `PHAROL_ORIGIN` is unset, while leaving default `sameOrigin` compatible with hosted HTTPS on `/api/providers` and `/api/mcp`) and caps body size at `64 KB`. Custom RSS/Substack feed URLs in `news.customFeeds` (capped at `<= 25` enabled feeds, `5,000 ms` per-feed timeout, and `2 MB` max XML response) must pass dedicated `validateFeedUrl` validation preserving query strings while rejecting non-HTTP(S) schemes, embedded credentials, `localhost`/`*.localhost`/`*.local`, and literal private/loopback/link-local IPv4 (`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `0.0.0.0/8`) and IPv6 (`::`, `::1`, `fc00::/7`, `fe80::/10`, `::ffff:*`) addresses.
    *   **License compliance**: DuckDuckGo HTML scraping stays isolated in `lib/providers/web/duckduckgo.ts` with `AGPL-3.0-or-later` attribution updated in [`third_party/searxng/NOTICE.md`](../../third_party/searxng/NOTICE.md).
*   **Performance & Latency**:
    *   Normal `'all'` queries stay bounded to `5` logical slots (`<= 5` core web/AI calls; `6–8` HTTP calls with optional entity Wikidata and lightweight news RSS strip), with a `4,500 ms` per-slot deadline (`<= 2` Tier 1 fast-failover attempts + `<= 1` Tier 2 overflow attempt, never chaining after a timeout).
    *   Global pacers (`DDG 20 RPM`, `Exa <= 2 QPS`, `Parallel >= 1,500 ms + single-flight Mcp-Session-Id`) prevent local MCP bursts from tripping HTTP `202`/`429`.
    *   `SearchProfile` reads use async `fs.promises.stat` (`mtimeMs + size`) so warm requests perform zero JSON parsing from disk; Google News `Fbv4je` hybrid decoding runs only on the `news` vertical (`MAX_HYBRID_GNEWS_DECODES = 6`, concurrency `<= 3`, total batch deadline `<= 2,500 ms`, `2,000 ms` per-item timeout).
*   **Rollout & Rollback**:
    *   Browser `localStorage` clears legacy `searx_active_engines` / `searx_active_engines_v` (pruning `google`, `bing`, `freeserp`, `exa-code`, `firecrawl-dev` via one-time cleanup) so `~/.pharol/config.json` serves as the single persistent authority.
    *   Disk `SearchProfile` reads and `openProviders` (`lib/provider-credentials.ts`) strip unknown fields/engine IDs safely on rollback without throwing or wiping cookies.
    *   Deleting `~/.pharol/config.json` (or calling `DELETE /api/config` / `pharol config reset`) reverts to `DEFAULT_SEARCH_PROFILE`.

### Risks, Limits & Mitigations

| Risk / Failure Mode | Impact / Limit | Mitigation |
| :--- | :--- | :--- |
| **Undocumented keyless API revocation or schema drift** (`Keenable`, `Tavily REST`, `You /mcp/free`, `Parallel`, `Exa`, `TinyFish`, `Firecrawl`) | Keyless endpoints return `401`/`403`/`429` or change JSON payload shape simultaneously | Classifier routes failures to `cooldown`/`unsupported`, falls over through remaining Tier 1 -> Tier 2 user keys, and falls back to zero-AI native sources (`Wikipedia`, `DDG`, `Marginalia`, `GitHub`, `OpenAlex`, `Europe PMC`, `CrossRef`, RSS wires) |
| **`impit` TLS/HTML drift on `DDG`, `grep.app`, `Substack`** | Upstream bot defense blocks `firefox144` or alters HTML selectors | DDG `202`/`.anomaly-modal` triggers `10 min` cooldown + `t=0` 2nd AI slot (`You.com`); `grep.app` failure degrades gracefully inside `code`; Substack `?q=` falls back to `Keenable site:substack.com` |
| **Google News `Fbv4je` RPC breakage or EU `consent.google.com` wall** | Batch decode fails or rate-limits on Google News URLs | RSS `<source url>` already drives sports filtering, paywall tagging, and diversity dampening at `0 ms`; `consent.google.com`/`429` trips a `15 min` `gnews-decoder` cooldown; Bing News RSS and regional/global open wires remain primary |
| **Cross-process cooldown drift (Web UI vs `pharol-cli` vs stdio MCP)** | Short-lived CLI processes start without the running Next.js server's in-memory `CooldownLedger` | Runtime singletons anchor on `globalThis` per Node process; rare CLI-vs-Web `429` collisions self-heal within one fast-failover call (`~300 ms`), avoiding the complexity of a background daemon or 3rd state file |
| **`2,500`-byte encrypted cookie limit across ~18 provider keys** | Saving 10+ long JWT/API keys in the browser cookie triggers `400` payload limit | Keys tab displays a live remaining-byte meter (`N / 2,500 B`) and guides multi-key users to `.env` / OS environment variables |

--------------------------------------------------------------------------------

## Additional Resources

*   Workspace styling & news-ranking invariants: [AGENTS.md](../../AGENTS.md)
*   Existing core architecture docs: [lib/README.md](../../lib/README.md), [app/api/README.md](../../app/api/README.md), [scripts/README.md](../../scripts/README.md), [packages/cli/README.md](../../packages/cli/README.md)
*   Third-party attributions: [third_party/searxng/NOTICE.md](../../third_party/searxng/NOTICE.md), [third_party/paper-search/NOTICE.md](../../third_party/paper-search/NOTICE.md)
*   **Live Empirical Probe Basis (`2026-12-01`–`2026-12-02`)**: All latency, exact-URL overlap, per-tool MCP auth behavior, and error-envelope claims in this design were measured live from this host across a 3-query web benchmark (24 top-8 URLs per provider across 8 providers), a 3-query news AI benchmark across 6 providers, isolated single-tool MCP `tools/call` probes, live `Fbv4je` Google News decoding checks, and live `code` + 10-API `science` header probes (`OpenAlex`, `Semantic Scholar`, `Europe PMC`, `CrossRef`, `arXiv`, `grep.app` via `impit firefox144`).

## Future Improvements

*   **Pluggable Free-Tier Adapters**: Add concrete adapters for Brave Search, Serper, Octen, and The Guardian Open Platform via the 1-file + 1-manifest-entry contract.
*   **Specialty Vertical Views & MCP Tools**: Expose already-verified keyless Exa categories (`company`, `people`, `personal site`, `financial report`) and You.com `you-discover`, plus keyed Exa `agent_run` / `deep_search_exa` and Firecrawl `crawl`/`map`.
*   **Optional Go Core Port**: Port directly from the pure-TS `run` adapters and manifest boundaries if a native single-binary Go daemon becomes necessary for mobile or low-RAM hosts.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

Changes are organized into **5 buildable, testable phases** sequenced from schemas and core infrastructure outward to adapters, services, routes/UI, and CLI packaging. Each phase ends with a mandatory typecheck/test checkpoint (`npx tsc --noEmit && npm test` or phase-specific test run) so the repository passes typecheck and tests at every phase boundary. All modules under `lib/providers/*` and `lib/search/*` must use relative imports only (never `@/lib/...`) so `packages/cli/tsconfig.build.json` compiles without `paths` aliases.

### Phase 1 — Foundations, Schemas & Core Runtime (Gate: `npx tsc --noEmit && node --import tsx --test lib/search/opml.test.ts lib/search/profile.test.ts lib/search/runtime.test.ts lib/search/fusion.test.ts`)

#### 1. `lib/search-types.ts` (Modify)

*   **Type / Scope**: Shared Pure-TS Search, Credential & Reader Type Contracts (zero Next.js, React, or `node:*` imports).
*   **Proposed Changes**:
    *   Extend `UserProviderConfig` with `marginaliaApiKey?: string`, `youApiKey?: string`, and `jinaApiKey?: string`.
    *   Extend `ReaderContent['extractor']` union with `'tavily' | 'parallel' | 'exa' | 'you'`.
    *   Add `publisherUrl?: string` and `sourceDomain?: string` to `SearchResult`, and `tier?: 'keyless' | 'keyed'` to `EngineHealth`.
    *   After Item 7 is created in Phase 1, re-export `SearchProfile`, `FusionMethod`, `ExecutionStrategy`, and `SearchPolicyOverrides` from `./search/profile-schema`.

#### 2. `lib/providers/manifest.ts` (Create)

*   **Type / Scope**: Pure-TS Browser-Safe Provider Manifest (zero Next.js, React, or `node:*` imports).
*   **Proposed Changes**:
    *   Define and export `ProviderSpec` interface (`id`, `label`, `kind`, `categories`, `envKey?`, `userConfigField?: keyof UserProviderConfig`, `headerName?`, `supportsKeyless`, `supportsKeyed`, `engineFamily`, `defaultWeight`, `tier2AllowanceRank?`, `explicitOnly?`, `rateMeta: { keyless?: string; keyed?: string }`).
    *   Populate `PROVIDER_MANIFEST` using canonical IDs (`keenable`, `tavily`, `parallel`, `exa`, `tinyfish`, `you`, `firecrawl`, `jina-reader`, `jina-search`, `duckduckgo`, `wikipedia`, `marginalia`, `github`, `stackoverflow`, `grep-app`, `context7`, `deepwiki`, `gitmcp`, `npm`, `crates`, `pypi`, `mdn`, `hackernews`, `openalex`, `europepmc`, `crossref`, `arxiv`, `semanticscholar`, `inspire`, `hal`, `pubmed`, `openaire`, `datacite`, `core`, `google-news`, `bing-news`, `duckduckgo-news`, `substack`, `openverse`, `wikimedia`, `youtube`, `internet-archive`), registering `marginaliaApiKey` (`x-pharol-marginalia-key`), `youApiKey` (`x-pharol-you-key`), and `jinaApiKey` (`x-pharol-jina-key`) alongside existing `UserProviderConfig` fields (`context7ApiKey`, `semanticScholarApiKey`, `coreApiKey`, `openAlexApiKey`, `githubToken`, `exaApiKey`, `firecrawlApiKey`, `tavilyApiKey`, `parallelApiKey`, `keenableApiKey`, `tinyfishApiKey`, `openDeepWikiUrl`). Mark `core` (`envKey: 'CORE_API_KEY'`, `userConfigField: 'coreApiKey'`, `headerName: 'x-pharol-core-key'`, `defaultWeight: 1.12`, `explicitOnly: true`) and `gitmcp` (`defaultWeight: 1.22`), and bind `openDeepWikiUrl` (`headerName: 'x-pharol-opendeepwiki-url'`, `envKey: undefined`) to `deepwiki`.
    *   Assign `tier2AllowanceRank` (`1..8`: `keenable`, `jina-search`, `tavily`, `firecrawl`, `exa`, `you`, `parallel`, `tinyfish`), `engineFamily` (`bing-news` & `duckduckgo-news` -> `bing-news-index`; `jina-reader` & `jina-search` -> `jina`), preserve existing weights from `lib/search-engine.ts:392-481` (`keenable: 1.16`, `tavily: 1.2`, `parallel: 1.2`, `tinyfish: 1.14`, etc.), and add net-new defaults (`you: 1.15`, `jina-search: 1.0`, `grep-app: 1.1`, `substack: 1.1`, `google-news: 1.1`).
    *   Export selectors: `getProviderSpec`, `getProvidersByCategory`, `getUserConfigFields` (deduplicating by `userConfigField` so `jina-reader` & `jina-search` emit a single `jinaApiKey` entry), `getEnvKeyMap` (excluding entries with `envKey: undefined`, mapping canonical `JINA_API_KEY` to `jina`), `getEngineFamilies`, and `getDefaultEngineWeights`.

#### 3. `lib/providers/types.ts` & `lib/providers/http.ts` (Create)

*   **Type / Scope**: Pure-TS Adapter & HTTP/MCP Transport Contracts (zero Next.js, React, or `node:*` imports).
*   **Proposed Changes**:
    *   In `lib/providers/types.ts`: export `OutcomeStatus` (`'ok' | 'empty' | 'cooldown' | 'auth_required' | 'unsupported' | 'error'`), `ProviderOutcome<T = SearchResult[]>` (`{ status: OutcomeStatus; data: T; tier: 'keyless' | 'keyed'; retryAfterMs?: number; error?: string }`), `AdapterExecutionContext` (`tier: 'keyless' | 'keyed'`, `apiKey?: string`, `category: SearchCategory`, `timeRange: TimeRange`, `region: SearchRegion`, `page: number`, `signal?: AbortSignal`, `pacerWaitMs?: number`, `site?: string`, `parsedQuery?: ParsedSearchQuery`, `maxResults?: number`, `timeoutMs?: number`, `exaCategory?: 'github' | 'publication' | 'pdf' | 'news'`, `startPublishedDate?: string`, `domainType?: 'news' | 'web'`, `jinaMode?: 'reader' | 'search' | 'ssrn' | 'images' | 'pdf' | 'arxiv'`), `ProviderAdapter` (`id: string`, `run(query: string, ctx: AdapterExecutionContext): Promise<ProviderOutcome>`), and `ReaderAdapter` (`id: string`, `extract(url: string, ctx: AdapterExecutionContext): Promise<ProviderOutcome<ReaderContent | null>>`). Document JSDoc invariants: adapters never read `process.env` directly, use relative imports only, and avoid lookaround regexes.
    *   In `lib/providers/http.ts`: export `fetchWithDeadline(url, init, timeoutMs, parentSignal?)` (composing `AbortSignal.any`), `callMcpTool(endpoint, headers, toolName, args, timeoutMs, signal?)`, and `parseMcpJsonRpcEnvelope(raw: string): { text: string | null; isError: boolean; rpcError?: { code?: number; message?: string } }`.

#### 4. `lib/search/url-utils.ts` (Create)

*   **Type / Scope**: Pure-TS Public Feed URL Validator (zero `node:*` imports).
*   **Proposed Changes**: Implement synchronous `validateFeedUrl(rawUrl: string): string | null` preserving URL query strings (do not strip `?format=rss`): accept `http:`/`https:` only, reject embedded `username`/`password`, reject `localhost` / `*.localhost` / `*.local`, reject literal IPv4 `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `0.0.0.0/8`, and literal IPv6 `::`, `::1`, `fc00::/7`, `fe80::/10`, `::ffff:*`.

#### 5. `lib/search/opml.ts` (Create)

*   **Type / Scope**: Pure-TS Browser-Safe OPML Import / Export Helper (zero Cheerio or `node:*` imports).
*   **Proposed Changes**: Implement `parseOpmlFeeds(xml: string, maxFeeds = 25)` using pure string/regex attribute parsing over `<outline ...>` tags (zero external entity resolution, validating every `xmlUrl` with `validateFeedUrl`, dropping invalid/private URLs) and `serializeOpmlFeeds(feeds)` for Settings export.

#### 6. `lib/search/storage.ts` (Create)

*   **Type / Scope**: Node Async Atomic JSON Persistence Layer (`node:fs`, `node:path`, `node:os`).
*   **Proposed Changes**:
    *   Implement `resolveDataDir()` (`PHAROL_DATA_DIR` or `path.join(os.homedir(), '.pharol')`) and `resolveConfigPath()` (`PHAROL_CONFIG_PATH` or `path.join(resolveDataDir(), 'config.json')`).
    *   Implement async `readJsonWithMtime<T>(filePath)` using `fs.promises.stat` comparing `(mtimeMs, size)` before calling `fs.promises.readFile` / `JSON.parse`, catching malformed/corrupt JSON on disk and returning `null` so callers fall back safely to defaults without HTTP `500`.
    *   Implement async `writeJsonAtomic(filePath, data)` backed by an in-process per-path promise mutex: `await fs.promises.mkdir(dir, { recursive: true, mode: 0o700 })`, open and write `<file>.<pid>.<rand>.tmp` (`mode: 0o600`), `await handle.sync()`, `await handle.close()` prior to `fs.promises.rename`, retry rename up to 3 times at `25 ms / 50 ms / 100 ms` backoff on Windows `EPERM`/`EBUSY`, and `try/finally` unlink of leftover `.tmp`.
    *   Implement `GNewsUrlCache` (`resolveDataDir()/gnews-url-cache.json`) supporting batched `setMany(entries)` read-merge-write with `5,000`-entry LRU eviction and empty-cache fallback on corrupt JSON.

#### 7. `lib/search/profile-schema.ts` & `lib/search/profile.ts` (Create)

*   **Type / Scope**: Split Browser-Safe Profile Schema (`profile-schema.ts`, zero `node:*` imports) & Node File Store (`profile.ts`).
*   **Proposed Changes**:
    *   In `lib/search/profile-schema.ts`: export `SearchProfile`, `AiPoolConfig`, `ExecutionStrategy`, `SelectionMode`, `FusionMethod`, and flat `SearchPolicyOverrides` (`{ fusion?: FusionMethod; strategy?: ExecutionStrategy; tier1?: string[]; noAi?: boolean; engines?: string[]; profile?: string; profilePatch?: DeepPartial<SearchProfile> }`).
    *   Define `DEFAULT_SEARCH_PROFILE` with full typed category and reader defaults:
        *   `categories.all`: `activeEngines: ['wikipedia', 'duckduckgo', 'marginalia', 'google-news', 'bing-news']`, `intentGating: true`, `aiPool: { slots: 1, expandOnCoreFailure: true, coreFailureSubstitute: 'you', strategy: 'keyless-first', selectionMode: 'priority', tier1Chain: ['keenable', 'tavily', 'you'], tier2Chain: ['keenable', 'jina-search', 'tavily', 'firecrawl', 'exa', 'you', 'parallel', 'tinyfish'], slotDeadlineMs: 4500, maxTier1Attempts: 2, maxTier2Attempts: 1 }`.
        *   `categories.code`: `activeEngines: ['github', 'stackoverflow', 'grep-app', 'context7', 'npm', 'crates', 'pypi', 'mdn', 'deepwiki', 'hackernews']`, `signalGating: true`, `aiPool: { slots: 1, expandOnCoreFailure: false, strategy: 'keyless-first', selectionMode: 'priority', tier1Chain: ['parallel', 'exa', 'keenable'], tier2Chain: ['parallel', 'exa', 'keenable'], slotDeadlineMs: 4500, maxTier1Attempts: 2, maxTier2Attempts: 1 }`.
        *   `categories.science`: `activeEngines: ['openalex', 'europepmc', 'crossref', 'arxiv', 'semanticscholar', 'inspire', 'hal']`, `signalGating: true`, `aiPool: { slots: 1, expandOnCoreFailure: false, strategy: 'keyless-first', selectionMode: 'priority', tier1Chain: ['exa', 'keenable', 'parallel'], tier2Chain: ['exa', 'keenable', 'parallel', 'jina-search'], slotDeadlineMs: 4500, maxTier1Attempts: 2, maxTier2Attempts: 1 }`.
        *   `categories.news`: `activeEngines: ['google-news', 'bing-news', 'duckduckgo-news', 'substack']`, `aiPool: { slots: 1, expandOnCoreFailure: false, strategy: 'keyless-first', selectionMode: 'priority', tier1Chain: ['tinyfish', 'exa', 'keenable'], tier2Chain: ['tinyfish', 'exa', 'keenable'], slotDeadlineMs: 4500, maxTier1Attempts: 2, maxTier2Attempts: 1 }`.
        *   `categories.images`: `activeEngines: ['openverse', 'wikimedia']`, `aiPool: { slots: 1, expandOnCoreFailure: false, strategy: 'keyless-first', selectionMode: 'priority', tier1Chain: ['firecrawl', 'parallel'], tier2Chain: ['firecrawl', 'parallel', 'jina-search'], slotDeadlineMs: 4500, maxTier1Attempts: 2, maxTier2Attempts: 1 }`.
        *   `categories.videos`: `activeEngines: ['youtube', 'internet-archive']` (`aiPool` omitted).
        *   `reader`: `{ strategy: 'keyless-first', standardChain: ['jina-reader', 'keenable', 'firecrawl', 'tavily', 'parallel', 'exa', 'you'], jsCloudflareChain: ['jina-reader', 'firecrawl', 'tavily', 'parallel', 'exa', 'you'], tier2Chain: ['jina-reader', 'firecrawl', 'keenable', 'tavily', 'exa', 'you', 'parallel'] }`.
        *   `news`: `{ region: 'auto', googleNewsDecode: 'hybrid', maxGoogleNewsDecodes: 6, substackSearch: true, runOnEmptyQuery: false, customFeeds: [] }`.
        *   `fusion`: `{ method: 'rrf', rrfK: 60, engineWeights: getDefaultEngineWeights(), engineFamilies: getEngineFamilies() }`.
    *   Export `PROFILE_PRESETS`: `balanced` (`DEFAULT_SEARCH_PROFILE`); `zero-ai` (sets `aiPool.slots: 0` across all AI-enabled categories including `images`); `max-recall` (sets `all.aiPool.slots: 2`, `all.aiPool.tier1Chain: ['keenable', 'tavily', 'parallel', 'you', 'exa']`, `code.signalGating: false`, `science.signalGating: false`, `news.maxGoogleNewsDecodes: 12`).
    *   Export `sanitizeProfileForRead(raw)` (falls back to `DEFAULT_SEARCH_PROFILE` on corrupt/non-object disk JSON, deep-merges defaults, strips unknown fields/engine IDs on rollback), `validateProfileForWrite(raw)` (strict: throws structured error on unknown engine IDs, invalid `validateFeedUrl`, or `customFeeds.length > 25`), and `setProfilePath(profile, dotPath, rawValue)` (coercing `'true'`/`'false'`, finite numbers, JSON arrays, or comma-separated strings for `string[]` paths).
    *   In `lib/search/profile.ts` (Node only): export `loadSearchProfile(overrides?)`, `saveSearchProfile(profile)`, and `resetSearchProfile()`.

#### 8. `lib/server-cache.ts` (Modify)

*   **Type / Scope**: Consolidated Split Cooldown Ledger & Tier-Partitioned Cache.
*   **Proposed Changes**:
    *   Anchor runtime stores (`searchResponseCache`, `cooldownLedger`, `globalPacers`, `parallelSessionStore`, `ddgVqdCache`) on `globalThis` so Next.js route chunks share a single in-process instance.
    *   Implement split cooldown keys: `${providerId}:keyless` vs `${providerId}:keyed:${sha256Prefix12(apiKey)}` (256-entry LRU) with `isCooldownActive`, `recordCooldown`, `recordSuccess`, `snapshotKeylessStatus()` (keyless entries only, returning `{ providerId, tier: 'keyless', retryAt, remainingUsd? }` for public `/api/capabilities`), and `snapshotRedactedCooldowns()` (keyless plus redacted keyed entries without key hashes for same-origin `/api/config`). Keep legacy exports `isEngineCoolingDown`, `recordEngineRateLimit`, and `recordEngineSuccess` as thin wrappers over `CooldownLedger` so `lib/server-search.ts` compiles in Phases 1–2 before migrating in Phase 3.
    *   Update `buildSearchCacheKey` to accept `(normalizedQuery, category, region, timeRange, page, includeConceptOverview, effectiveProfileHash, effectiveTier)` alongside backward-compatible optional legacy fields (`engines?`, `providerScope?`) during Phases 1–2, and export `computeCategoryKeyHash(category, resolvedProviders)` (12-char hex SHA-256 over sorted `${providerId}=${sha256Prefix12(key)}` entries scoped to `category`).
    *   Make `clearSearchCache()` reset `cooldownLedger`, `globalPacers`, `parallelSessionStore`, `ddgVqdCache`, and `searchResponseCache`.

#### 9. `lib/search/runtime.ts` (Create)

*   **Type / Scope**: Keyless-First Scheduler & Global Pacers (zero Next.js/React imports).
*   **Proposed Changes**:
    *   Implement `GlobalPacers` (`ddg`: `20 RPM` / `1,500 ms` min spacing; `exa`: `2 QPS` / `500 ms` min spacing; `parallel`: `1,500 ms` min spacing) with `maxPacerWaitMs = 1500` deadline guard.
    *   Declare static cooldown TTL constants (`DDG_202_MS = 10 * 60_000`, `QUOTA_429_MS = 5 * 60_000`, `TAVILY_CAP_MS = 6 * 60 * 60_000`, `ARXIV_403_MS = 15 * 60_000`, `UPSTREAM_5XX_MS = 2 * 60_000`, `GNEWS_CONSENT_MS = 15 * 60_000`) plus dynamic `msUntilNextUtcMidnight(now?)` for OpenAlex.
    *   Implement `executeAiPoolSlot(poolConfig, query, ctx, adapters, excludeProviderIds?)` (excluding providers already running in slot 1 when dispatching slot 2; supporting `strategy`, `selectionMode`: `priority` / `weighted-rotation` [`[Keenable 0.7 / Tavily 0.3 normalized]` for `'all'`, normalized equal weights fallback when users edit `tier1Chain` to other/additional providers] / `round-robin` [per-category atomic cursor], `slotDeadlineMs = 4500`, `maxTier1Attempts = 2`, `maxTier2Attempts = 1`) and `executeWithKeylessFirst<T>(tier1Chain, tier2Chain, strategy, ctx, invoke)` for vertical/reader chains.

#### 10. `lib/search/fusion.ts` (Create)

*   **Type / Scope**: Calibrated 4-Mode Fusion Engine (zero Next.js/React imports, no import from `lib/search-engine.ts`).
*   **Proposed Changes**:
    *   Move pure scoring helpers (`prepareLexicalQuery`, `computeLexicalBoost`, `computeRecencyBoost`, `computeRegionalDomainBoost`, `CATEGORY_ENGINE_WEIGHTS` from `lib/search-engine.ts:450-481`, and `DIRECT_WIRE_DEFAULT_WEIGHTS`: `rtp: 1.24`, `publico: 1.22`, `observador: 1.2`, `eco: 1.2`, `bbc: 1.18`, `npr: 1.16`, `guardian: 1.16`, `noticiasaominuto: 1.16`, `arstechnica: 1.1`) into `lib/search/fusion.ts` so `lib/search-engine.ts` imports from `fusion.ts` with zero circular dependencies.
    *   Resolve logical domain on every result via `item.sourceDomain || extractDomain(item.publisherUrl || item.url)` for hostname diversity dampening and regional domain boost.
    *   Export `fuseAndRankResults(results, query, options, fusionConfig)` implementing the four calibrated equations (`rrf` default using `(rrfK + 1) / (rrfK + rank) × 2.5 × w`, `consensus`, `weighted`, `recency`), preserving `CATEGORY_ENGINE_WEIGHTS` and `DIRECT_WIRE_DEFAULT_WEIGHTS` beneath explicit user `fusion.engineWeights` overrides.

#### 11. Phase 1 Unit Tests & `package.json` Registration (Create / Modify)

*   **Type / Scope**: Unit Tests for Schemas, Storage, Runtime & Fusion + Test Runner Registration.
*   **Proposed Changes**:
    *   Create `lib/search/opml.test.ts` (OPML parsing, private/loopback rejection), `lib/search/profile.test.ts` (atomic write, `(mtimeMs, size)` cache hit/invalidation, corrupt-JSON fallback, strict write vs permissive read rollback stripping, `validateFeedUrl` SSRF checks, `setProfilePath` coercion, isolated temp `PHAROL_DATA_DIR` / `PHAROL_CONFIG_PATH`), `lib/search/runtime.test.ts` (`keyless-first` key preservation, Tier 1 `<= 2` + Tier 2 `<= 1` transition, `4.5s` deadline, split cooldown isolation, slot-1/slot-2 dedup, pacers), and `lib/search/fusion.test.ts` (`rrf` calibrated scale matching additive boosts, `consensus`, `weighted`, `recency`, `bing-news-index` dedup, `CATEGORY_ENGINE_WEIGHTS`, `<source url>` `sourceDomain` diversity dampening).
    *   Register all four new test files explicitly in `package.json:14` `"test"`.

---

### Phase 2 — Modular Provider Adapters & OpenAlex (Gate: `npx tsc --noEmit && node --import tsx --test lib/providers/news/gnews-decoder.test.ts`)

#### 12. `lib/providers/web/duckduckgo.ts`, `marginalia.ts`, `grep-app.ts` (Create)

*   **Type / Scope**: Web Search Adapters (`lib/providers/web/*`).
*   **Proposed Changes**:
    *   `duckduckgo.ts` (`AGPL-3.0-or-later`): isolate DuckDuckGo HTML search via `browserFetch(..., 'firefox144')` reusing shared browser headers from `lib/browser-transport.ts`; classify HTTP `202` and `.anomaly-modal` / `#challenge-form` as `status: 'cooldown'`; on `POST` `303`/`202`, execute the single `GET https://html.duckduckgo.com/html/?q=...` fallback (preserving `kl`/`df`) before returning `cooldown` (`DDG_202_MS`); store extracted `vqd` per query in `globalThis` `ddgVqdCache` (cleared by `clearSearchCache()`); support optional `i.js`/`v.js`/`news.js` helpers.
    *   `marginalia.ts`: migrate from legacy host `api.marginalia.nu` to `https://api2.marginalia-search.com/search`; use `API-Key: public` when `ctx.tier === 'keyless'` (`429 QPM Limit Exceeded` -> `cooldown`) and send `API-Key: ${ctx.apiKey}` when `ctx.tier === 'keyed'` (zero direct `process.env` reads).
    *   `grep-app.ts`: call `https://grep.app/api/search` via `browserFetch(..., 'firefox144')` and map JSON hits into `SearchResult[]`.

#### 13. `lib/providers/ai/keenable.ts`, `tavily.ts`, `parallel.ts`, `exa.ts`, `tinyfish.ts`, `you.ts`, `firecrawl.ts`, `jina.ts` (Create)

*   **Type / Scope**: AI Search & Extraction Adapters (`lib/providers/ai/*`).
*   **Proposed Changes**: Use `lib/providers/http.ts` (`fetchWithDeadline`, `callMcpTool`, `parseMcpJsonRpcEnvelope`) and enforce `AI_PAGE1_FETCH_COUNT = 12` on `page = 1` across every AI search adapter:
    *   `keenable.ts`: keyless `https://api.keenable.ai/mcp-public` and keyed `https://api.keenable.ai/mcp` (`X-API-Key`) for `search_web_pages` (`mode: 'pro'`, `max_results: 12`, `output_format: 'json'`) and `fetch_page_content` (`ReaderAdapter`).
    *   `tavily.ts`: REST-only base `https://api.tavily.com` keyless (`X-Tavily-Access-Mode: keyless`) and keyed (`Authorization: Bearer`) for `/search` (`max_results: 12`) and `/extract`; detect HTTP `200` JSON `code` (`monthly_cap_reached*` -> `cooldown`, `unsupported_endpoint` -> `unsupported`).
    *   `parallel.ts`: `https://search.parallel.ai/mcp` (`web_search`, `web_fetch`) and `https://mcp.parallel.ai/mcp` (`image_search`) with single-flight `Mcp-Session-Id` store, `>= 1,500 ms` pacing, `1` session re-init retry on `404`/expired JSON-RPC when remaining deadline `>= 1,500 ms`, and Tier 2 `x-api-key` reusing the same MCP endpoints.
    *   `exa.ts`: endpoint pinned to `https://mcp.exa.ai/mcp?tools=web_search_exa,web_fetch_exa,web_search_advanced_exa` (`numResults: 12`, reusing MCP endpoint with `x-api-key` for Tier 2); `web_search_exa` for code docs fallback; `web_search_advanced_exa` for `category: 'github' | 'publication' | 'pdf' | 'news'` (+ `startPublishedDate`); `web_fetch_exa` for reader; `<= 2 QPS` pacer.
    *   `tinyfish.ts`: `https://agent.tinyfish.ai/mcp` (`X-TinyFish-Access-Mode: keyless` or `X-API-Key`) calling `search` (`max_results: 12`, `domain_type: 'news'` for News `?q=`; `domain_type: 'web'` + `page` for optional `page > 1` override).
    *   `you.ts`: keyless `https://api.you.com/mcp/free` (`you-search`, `you-extract`) and keyed `https://api.you.com/mcp` (`Authorization: Bearer`); inspect HTTP `200` JSON-RPC via `parseMcpJsonRpcEnvelope` from `../http` so `isError: true` returns `status: 'cooldown'`.
    *   `firecrawl.ts`: base `https://api.firecrawl.dev` keyless & keyed (`Authorization: Bearer`) REST `/v2/search` (`limit: 12`, `sources: ['images']` or `'web'` overflow) and `/v2/scrape` (`ReaderAdapter` for Path B Cloudflare/JS extraction).
    *   `jina.ts`: Tier 1 keyless `https://r.jina.ai/<url>` (tracking `x-ratelimit-limit` / `x-ratelimit-remaining` headers, classifying `x-ratelimit-remaining === '0'` or HTTP `429` as `cooldown`; Tier 2 sends `Authorization: Bearer ${ctx.apiKey}`); export `fetchJinaMarkdown(url, ctx)` (`1,400 ms` timeout helper for `app/api/answer/route.ts`); Tier 2 `https://s.jina.ai/` (`X-Respond-With: no-content`) and `https://mcp.jina.ai/v1` (`Authorization: Bearer ${ctx.apiKey}`, tools: `search_ssrn`, `search_images`, `extract_pdf`, and `search_arxiv` gated to native `arxiv:keyless` cooldown).

#### 14. `lib/providers/news/gnews-decoder.ts` & `regional-wires.ts` (Create)

*   **Type / Scope**: News Wire Packs, Substack Search & Google News Hybrid Decoder (`lib/providers/news/*`).
*   **Proposed Changes**:
    *   `gnews-decoder.ts`: localize Google News RSS (`hl`, `gl`, `ceid` from `resolveRegionProfile`), parse `<source url>` into `publisherUrl` / `sourceDomain` at zero extra HTTP cost, normalize both `/rss/articles/<token>` and `/articles/<token>` paths, check `GNewsUrlCache`, batch-decode up to `MAX_HYBRID_GNEWS_DECODES = 6` uncached unique tokens (concurrency `<= 3`, `2,000 ms`/item, `2,500 ms` total batch deadline; `GET https://news.google.com/articles/<token>` extracting `data-n-a-sg` and `data-n-a-ts` -> `POST https://news.google.com/_/DotsSplashUi/data/batchexecute` with `Content-Type: application/x-www-form-urlencoded` and `f.req` form body wrapping `Fbv4je` `garturlreq` tuple, stripping leading `)]}'` anti-XSSI prefix; `15 min` circuit-breaker cooldown on `consent.google.com` / HTTP `429` / parse failure), flush resolved URLs once post-batch, and export `decodeGoogleNewsUrl`.
    *   `regional-wires.ts`: move hardcoded Portuguese feeds from `lib/news-service.ts` into `REGIONAL_WIRE_PACKS['pt-PT']` (preserving RTP & Notícias ao Minuto URLs); populate direct RSS feeds (confirming HTTP `200` valid XML before committing) for `en-US` (NPR/PBS NewsHour/NYT RSS), `en-GB` (BBC/Guardian/Sky), `pt-BR` (Agência Brasil/G1/UOL), `es-ES` (RTVE/El País/elDiario.es), `fr-FR` (France 24/Le Monde/RFI), `de-DE` (Tagesschau/DW/Der Spiegel), global wires (`BBC`, `NPR`, `Guardian`, `Ars`, `DW`, `Al Jazeera`, `France 24`, `Politico EU`, `The Conversation`, `Rest of World`, topic-gated `HN Algolia`, `Lobste.rs`, `Spaceflight News API v4`), and matching `OPEN_WIRE_DOMAINS` entries. Add Substack `https://substack.com/api/v1/top/search?query=...&page=0` (`item.type === 'post'`) via `browserFetch(..., 'firefox144')` with Keenable `site:substack.com` fallback gated strictly to explicit `?q=` queries.

#### 15. `lib/openalex.ts` (Modify)

*   **Type / Scope**: Academic Client Keyless-First Integration.
*   **Proposed Changes**: Wire `openAlexGet` into `CooldownLedger` (`openalex:keyless`), accept optional `options?: { strategy?: ExecutionStrategy }` (defaulting to `'keyed-first'` when callers such as `lib/paper-tools.ts` explicitly pass `apiKey`, preserving `lib/paper-tools.test.ts:21-45, 104-120`, while `runMetasearch` passes `profile.categories.science.aiPool?.strategy ?? 'keyless-first'`), enforce `raw !== null && Number.isFinite(val) && val < minCallCostUsd` on `x-ratelimit-remaining-usd` + HTTP `429` for UTC-midnight failover to `OPENALEX_API_KEY`, and preserve strictly keyed mode when `path === 'rate-limit'`.

#### 16. Phase 2 Unit Tests & `package.json` Registration (Create / Modify)

*   **Type / Scope**: Phase 2 Decoder Unit Tests & Test Runner Registration.
*   **Proposed Changes**:
    *   Create `lib/providers/news/gnews-decoder.test.ts` (with isolated temp `PHAROL_DATA_DIR`) testing `<source url>` domain extraction, bounded `6`-item decode over `/rss/articles/` and `/articles/`, `Fbv4je` `)]}'` prefix stripping, circuit breaker on `consent.google.com` / `429` / parse failure, and `GNewsUrlCache` merge/LRU.
    *   Register `lib/providers/news/gnews-decoder.test.ts` explicitly in `package.json:14` `"test"`.

---

### Phase 3 — Core Services, Credentials & Ranking Wiring (Gate: `npx tsc --noEmit && npm test`)

#### 17. `lib/provider-config.ts` & `lib/user-provider-headers.ts` (Modify)

*   **Type / Scope**: Derived Environment & Header Metadata Modules.
*   **Proposed Changes**: Derive `ENV_KEYS` (`provider-config.ts`, excluding `openDeepWikiUrl`, keeping `CORE_API_KEY`) and deduplicated `USER_PROVIDER_HEADER_MAP` (`user-provider-headers.ts`, including `x-pharol-opendeepwiki-url` and a single collapsed `jinaApiKey` tuple) dynamically from `lib/providers/manifest.ts`.

#### 18. `lib/provider-credentials.ts` (Modify)

*   **Type / Scope**: Encrypted Credential Cookie & Same-Origin Guard.
*   **Proposed Changes**: Pass `{ ignoreUnknown: true }` from `openProviders` into `patchProviders` so rollback tolerance keeps existing cookie keys intact when an unknown key is present; keep `sameOrigin(req, requireOrigin, options?)` compatible with hosted HTTPS (`app/api/providers/route.ts:25`, `lib/provider-credentials.test.ts:55-115`, `lib/paper-tools.test.ts:104-120`) and add `{ requireLoopbackFallback?: boolean }` inside `providerOrigin(req)` to enforce loopback `Host` (`localhost`, `127.0.0.1`, `[::1]`) when `PHAROL_ORIGIN` is unset exclusively for local config writes. Keep `<= 2,500`-byte cap (`:36`) and never write `SearchProfile` to cookies.

#### 19. `lib/web-engines.ts` & `lib/search-engine.ts` (Modify)

*   **Type / Scope**: Compatibility Barrel, Bang Shortcuts & Ranking Delegation.
*   **Proposed Changes**:
    *   In `lib/web-engines.ts`: delete Google Web and Bing Web scrapers; shrink to a thin compatibility barrel exporting `duckduckgo` (`lib/providers/web/duckduckgo.ts`), `marginalia` (`lib/providers/web/marginalia.ts`), `WebEngineError`, and `WEB_ENGINES`.
    *   In `lib/search-engine.ts`: retain `extractBingTargetUrl` (`:351`) and `resolveRegionProfile` (`:1774`); re-export `parseMcpJsonRpcEnvelope` from `./providers/http` (alongside `parseMcpJsonRpcPayload`) and re-export scoring helpers from `./search/fusion`; update `BANG_SHORTCUTS` (`!docs` replaces `'exa-code'`/`'firecrawl-dev'` with `'parallel'`, `'exa'` and removes `'gitmcp'` from outbound engine lists since it is a 0-call card link); derive `ENGINE_WEIGHTS` & `ENGINE_FAMILY` from `lib/providers/manifest.ts` + `DIRECT_WIRE_DEFAULT_WEIGHTS`; and delegate `deduplicateAndRank` to `fuseAndRankResults` (`lib/search/fusion.ts`) preserving default call behavior.

#### 20. `lib/server-search.ts` (Modify)

*   **Type / Scope**: Core Metasearch Orchestrator.
*   **Proposed Changes**:
    *   Add `policyOverrides?: SearchPolicyOverrides` to `RunMetasearchOptions` (`:218`) and replace `./web-engines` imports (`:41`) with direct imports from `./providers/web/duckduckgo` and `./providers/web/marginalia`.
    *   Load `loadSearchProfile(overrides)` at entry; replace the ~28-call `'all'` fan-out with 5 logical slots (`Wikipedia` + optional QID `Wikidata`, paced `DuckDuckGo`, `Marginalia v2`, `categories.all.aiPool` via `executeAiPoolSlot` tracking `queryStartMs` so `t = 0` DDG cooldown or mid-flight `< 3` hits with `queryDeadlineMs - (Date.now() - queryStartMs) >= 1500` expands slot 2 using `excludeProviderIds` to prevent duplicate providers, plus `Bing + Google News` RSS strip with `Fbv4je` off); delete `ddgInstantTask`, `freeserpTask`, and `firecrawl-dev`.
    *   Delegate `effectiveCategory === 'news'` (`:2800-2801`) directly to `searchNews` (`lib/news-service.ts`), deleting duplicate `:897-1036` inside `newsTask()`, mapping `NewsResponse` (including `engineHealth`) into `SearchResponse`, and bypassing duplicate `deduplicateAndRank` inside `buildSnapshot`.
    *   Gate `codeTask()` behind `category === 'code' || (profile.categories.all.intentGating && searchIntent.isCode)` (fixing `:2816`); trim `codeTask()` to always-on `GitHub`, `Stack Overflow`, `grep.app` (`browserFetch`), `Context7`, `Parallel` AI slot (`-> Exa -> Keenable`), `hackernews` (`code` tab only), `GitMCP` (0-call card link), plus word-bounded signal-gated predicates: `crates` (`/\b(rust|cargo|crate|tokio)\b/i`), `npm` (`/\b(npm|node|react|next|typescript|ts|js)\b/i`), `pypi` (`/\b(python|pip|pydantic|fastapi|torch)\b/i`), `mdn` (`/\b(css|html|dom|fetch|web api|http)\b/i`), and `deepwiki` (`<= 2` probes on `code` tab or explicit `owner/repo` slug, `1` in `'all'`).
    *   Trim default `scienceTask()` to `OpenAlex` (passing `{ strategy: profile.categories.science.aiPool?.strategy ?? 'keyless-first' }`), `Europe PMC`, `CrossRef`, `arXiv` (`403` cooldown), plus gated `Semantic Scholar` (OpenAlex cooldown or `/\b(llm|transformer|neural|benchmark|cs\.)\b/i`), `INSPIRE-HEP` (`/\b(quantum|hep|particle|cern|arxiv:hep|higgs|lagrangian)\b/i`), `HAL` (`region === 'fr-FR' || /[àâçéèêëîïôûùüÿœæ]/i.test(query) || detectQueryRegionHint(query) === 'fr-FR'`), `categories.science.aiPool` (`Exa -> Keenable -> Parallel` with `Exa` `publication`/`pdf` on `science` tab), and keyed Jina (`search_ssrn` on `/\b(finance|ssrn|policy|economics)\b/i`, `extract_pdf` on `.pdf` URLs, `search_arxiv` only during `arxiv:keyless` cooldown). Keep `pubmed`, `openaire`, `datacite`, `core` callable and bypass `signalGating` whenever explicitly requested via `enginesParam` / `!pkg` / `!dataset` / `search_papers`.
    *   Wire `images` tab AI (`Firecrawl -> Parallel -> keyed Jina`, `slots: 1` on `balanced`, `0` on `zero-ai`, `0` AI on `videos`); replace `!hasUserOverrides` bypass (`:236, 311, 2825`) with tier-partitioned cache keys incorporating `enginesParam`/bang overrides in `effectiveProfileHash` and `computeCategoryKeyHash` in `effectiveTier`.

#### 21. `lib/news-service.ts` (Modify)

*   **Type / Scope**: News Metasearch Service.
*   **Proposed Changes**:
    *   Add `policyOverrides?: SearchPolicyOverrides` to `NewsOptions` (`:893`) and `engineHealth?: EngineHealth[]` to `NewsResponse` (`:901-907`).
    *   Consume `SearchProfile` (`categories.news.aiPool`, `news.*`); run `categories.news.aiPool` only when `Boolean(query) || profile.news.runOnEmptyQuery` (`0` AI calls on passive topic browsing).
    *   Specify region precedence: explicit non-`'auto'` `options.region` overrides `profile.news.region`; incoming `region === 'auto'` or omitted yields to explicit non-`'auto'` `profile.news.region` -> query hint -> `Accept-Language` -> `'global'`.
    *   Load `REGIONAL_WIRE_PACKS[region]` + global wires + validated `customFeeds` (enforcing `5,000 ms` per-feed timeout, `2 MB` streaming XML byte cap, SSRF-safe `redirect: 'error'` or `validateFeedUrl` target re-validation on redirects, and `!feed.topic || feed.topic === topic` matching).
    *   Re-enable localized Google News RSS (`:946` removed) passing logical domain (`item.sourceDomain || extractDomain(item.publisherUrl || item.url)`) into pre-decode dedup, `classifySportsNewsItem`, `classifySourceAccess`, regional domain boost, and diversity dampening alongside bounded hybrid `Fbv4je` decode (`<= 6`); preserve existing `matchesWholeWord` and filter regexes unchanged (per Non-Goals).

#### 22. `lib/reader-service.ts` (Modify)

*   **Type / Scope**: Failure-Aware Reader Pipeline.
*   **Proposed Changes**:
    *   Call `loadSearchProfile()` internally; unwrap remaining `news.google.com/articles/...` and `/rss/articles/...` links in `resolveTargetUrl` via `decodeGoogleNewsUrl`.
    *   Inspect response headers (`cf-mitigated`) and bounded HTML body even on `403`/`503` (before `if (res.ok)` at `:749`).
    *   Preserve `detectedAccess === 'subscription'` paywall short-circuit (`:786-807`) on `200`/`403` before external extractors; run Cloudflare (`403`/`503` `cf-mitigated` or challenge markers) and `<noscript>` / `<350`-char JS SPA detection on raw HTTP response/HTML **before** `extractFromHtml` (`:473`) strips `<noscript>`.
    *   Route Path A (`standardChain`) and Path B (`jsCloudflareChain`) through `executeWithKeylessFirst` sharing `CooldownLedger`.

#### 23. Phase 3 Unit Tests & `package.json` Registration (Create / Modify)

*   **Type / Scope**: Core Service Unit Tests & Test Runner Registration.
*   **Proposed Changes**:
    *   Create `lib/reader-service.test.ts` (paywall short-circuit on `200`/`403`, raw pre-strip `<noscript>`/`403` Path B routing, `r.jina.ai` cooldown fallback, `decodeGoogleNewsUrl`), `lib/news-service.test.ts` (`0` AI on browsing, `?q=` `TinyFish` slot, `<source url>` sports/paywall filtering, region precedence, `customFeeds` `redirect: 'error'`/`2 MB` cap), and `lib/openalex.test.ts` (`x-ratelimit-remaining-usd` finite numeric check, `rate-limit` staying keyed), using temp `PHAROL_DATA_DIR` / `PHAROL_CONFIG_PATH` fixtures (`fs.mkdtempSync`).
    *   Register all three new test files explicitly in `package.json:14` `"test"`.
    *   Update `lib/provider-adapters.test.ts` (temp `PHAROL_DATA_DIR` isolation; test both `'keyless'` shared and `'keyed:' + categoryKeyHash` isolated cache scopes at `:141-155`; `1`-to-`1` primary routing; `X-Respond-With: no-content`; Exa pinned `?tools=`), `lib/web-engines.test.ts` (remove Google/Bing/FreeSerp; add DDG `202` `.anomaly-modal` + `GET` retry + `vqd`, Marginalia v2 failover), `lib/provider-credentials.test.ts` (`ignoreUnknown` rollback tolerance; hosted HTTPS preserved on default `sameOrigin`; loopback enforcement on `requireLoopbackFallback: true`), `lib/search-engine.test.ts` (tier-partitioned cache, gated `codeTask()`, `BANG_SHORTCUTS`), and `lib/paper-tools.test.ts` (`openAlexGet('rate-limit')` and explicit-key `paper-tools` behavior, `!dataset` / explicit `search_papers`).

---

### Phase 4 — HTTP API Routes, MCP & Web UI (Gate: `npx tsc --noEmit && npm test && npm run build`)

#### 24. `app/api/config/route.ts` & `app/api/config/README.md` (Create)

*   **Type / Scope**: Same-Origin Profile Persistence Endpoint & Route Documentation.
*   **Proposed Changes**:
    *   `app/api/config/route.ts`: enforce `sameOrigin(req, requireOrigin, { requireLoopbackFallback: true })` (`403` on fail) and `'Cache-Control': 'private, no-store'` on every method. Expose `GET` (`{ profile, defaults, displayPath: '~/.pharol/config.json', liveCooldowns: snapshotRedactedCooldowns() }`), `PUT` (`415` non-JSON, `413` `> 64 KB`, `400` schema/SSRF/`customFeeds > 25`, atomic save returning `{ profile }`), and `DELETE` (`resetSearchProfile()`, returning `{ profile: DEFAULT_SEARCH_PROFILE }`).
    *   `app/api/config/README.md`: document `GET`/`PUT`/`DELETE` request/response contracts, `sameOrigin` loopback fallback, `validateFeedUrl` SSRF checks, and `no-store` cache headers.

#### 25. `app/api/providers/route.ts` (Modify)

*   **Type / Scope**: Provider Credential Cookie Metadata Extension.
*   **Proposed Changes**: Include `usedBytes: Buffer.byteLength(JSON.stringify(config))` and `maxBytes: 2500` in `GET`, `PATCH`, and `DELETE` JSON responses so `KeysQuotasTab` can render a live byte meter for the `HttpOnly` cookie, and assert both fields in `lib/provider-credentials.test.ts`.

#### 26. `app/api/capabilities/route.ts`, `app/api/answer/route.ts`, `app/api/search/route.ts`, `app/api/search/stream/route.ts`, `app/api/news/route.ts`, `app/api/mcp/route.ts` & `lib/mcp-tools.ts` (Modify)

*   **Type / Scope**: HTTP Search/News/Answer Routes & MCP Server Integration.
*   **Proposed Changes**:
    *   `capabilities/route.ts`: derive `envKeysActive` dynamically from `manifest.ts` (collapsing `JINA_API_KEY` -> `jina`, preserving `CORE_API_KEY` -> `core`, keeping `gemini: Boolean(process.env.GEMINI_API_KEY)`), and expose `keylessStatus: snapshotKeylessStatus()`.
    *   `answer/route.ts`: call `requestProviderContext(req)` so Tier 2 `jinaApiKey` overflow applies on keyless cooldown, and route `:195` through `fetchJinaMarkdown(url, ctx)` (`lib/providers/ai/jina.ts` + shared `CooldownLedger`).
    *   `search/route.ts`, `search/stream/route.ts`, `news/route.ts`: parse per-request `SearchPolicyOverrides` (`fusion`, `strategy`, `tier1`, `noAi` where `noAi=true|1`, returning HTTP `400` on invalid enum values).
    *   `mcp/route.ts` & `lib/mcp-tools.ts`: add `fusion`, `strategy`, `engines`, `noAi` optional inputs on `web_search`, `news_search`, and `academic_search` (returning JSON-RPC `-32602` on invalid override values); update stale descriptions at `lib/mcp-tools.ts:91, 106` and remove `Bing`, `Exa Code`, `FreeSerp`, `Firecrawl News`, `Tavily News` references; call `loadSearchProfile()` on each invocation.

#### 27. `lib/local-storage.ts` & `app/page.tsx` (Modify)

*   **Type / Scope**: Browser Storage Retirement & Main Page State Wiring.
*   **Proposed Changes**:
    *   `lib/local-storage.ts`: remove `setStoredActiveEngines` persistence and run a one-time cleanup (`:168-169, 244, 249, 263`) deleting legacy `'searx_active_engines'` and `'searx_active_engines_v'` keys so `~/.pharol/config.json` is the sole persistent authority.
    *   `app/page.tsx`: hydrate default engines/settings from `GET /api/config`, hold `ephemeralEngines: string[] | null` (initially `null`), extract one helper removing default `?engines=` at all three call sites (`:222-225`, `:335-338`, `:382-385`) so `?engines=` is sent only when `ephemeralEngines !== null`, add `'keenable'`, `'tavily'`, `'you'` to early-answer checks (`:278`), pass `activeRegion` (`data.region`) into `NewsPageView`, update `initialTab` calls (`:93, 767, 808, 831, 841`) for expanded `ModalTab`, and preserve `handleGoHome` resetting `category` to `'all'` and lockstep `OpticalVoidCanvas`/`OpticalTopMask` props per `AGENTS.md`.

#### 28. `components/PrivacyModal.tsx` & `components/settings/{KeysQuotasTab,EnginesFallbackTab,RankingFusionTab,RegionFeedsTab}.tsx` (Create / Modify)

*   **Type / Scope**: Settings Modal & 4 Declarative Configuration Tabs (`optical-void-glass-ui` compliant).
*   **Proposed Changes**:
    *   Migrate `components/PrivacyModal.tsx:348` modal container to `OpticalGlassPane`, widen `max-w-xl` -> `max-w-3xl`, preserve `'privacy'` and `'mcp'` tabs alongside `'keys' | 'engines' | 'fusion' | 'feeds'`, derive `envProviders` (`:323-335`) from `manifest.ts`, add `onProfileUpdated?: (profile: SearchProfile) => void`, and render explicit **Save Changes** / **Reset to Defaults** footer buttons for profile tabs.
    *   Implement `KeysQuotasTab` (displaying `usedBytes / 2,500 B` from `/api/providers` plus live draft delta estimation), `EnginesFallbackTab`, `RankingFusionTab`, and `RegionFeedsTab` inside squircle `.optical-aperture` wells using `Geist`/`Geist Mono`.

#### 29. `components/RegularSearchPage.tsx`, `components/AdvancedSearchPanel.tsx`, `components/NewsPageView.tsx`, `components/ReaderModeModal.tsx`, `components/CodePageView.tsx`, `components/AcademiaPageView.tsx` (Modify)

*   **Type / Scope**: Vertical Search Views & Engine Controls (`components/*`).
*   **Proposed Changes**:
    *   `RegularSearchPage.tsx`: thread `ephemeralEngines`, `onToggleEphemeralEngine`, `onResetEphemeralEngines`, and `onSaveEnginesAsDefault` props (`:32, 329-340`) between `app/page.tsx` and `AdvancedSearchPanel`.
    *   `AdvancedSearchPanel.tsx`: derive engines dynamically from `manifest.ts`, writing `?engines=` strictly as ephemeral override with "Save as default" calling `PUT /api/config`.
    *   `NewsPageView.tsx`: accept `activeRegion` prop synced with `data.region` / `profile.news.region` (keeping `Navbar` `searx_region` as session override), display active region badge, and update stale subtitle (`:83`, removing Firecrawl News / Tavily News claims).
    *   `ReaderModeModal.tsx`: update `extractorLabel` (`:126-143`) with `'tavily'`, `'parallel'`, `'exa'`, `'you'`.
    *   `CodePageView.tsx`: update `inferCodeSection` (`:75, 78, 194`) mapping `'grep-app'` -> `'repos'` and `'parallel'`, `'exa'`, `'keenable'` -> `'docs'`, and removing `'exa-code'`/`'firecrawl-dev'`.
    *   `AcademiaPageView.tsx`: add `'exa'`, `'keenable'`, `'parallel'`, `'jina-search'` chips alongside `'openalex'`, `'europepmc'`, `'crossref'`, `'arxiv'`, `'semanticscholar'`, `'inspire'`, `'hal'`, `'pubmed'`, `'openaire'`, `'datacite'`, `'core'` (`:108-121`; zero-count chips remain auto-hidden at `:264`), and update placeholder at `:207`.

#### 30. Phase 4 Unit Tests & `package.json` Registration (Create / Modify)

*   **Type / Scope**: API Route, Storage & MCP Unit Tests + Test Runner Registration.
*   **Proposed Changes**:
    *   Create `app/api/config/route.test.ts` (temp `PHAROL_CONFIG_PATH`, `GET` redacted cooldowns + `Cache-Control: private, no-store`, `PUT` `403` origin fail / `415` non-JSON / `413` `> 64 KB` / `400` SSRF & unknown ID, `DELETE` reset + `403`) and `lib/local-storage.test.ts` (stubbing `globalThis.window`/`localStorage`, verifying deletion of `'searx_active_engines'` / `'searx_active_engines_v'`).
    *   Update `lib/mcp-tools.test.ts` for new `fusion`/`strategy`/`engines`/`noAi` args, `-32602` validation errors, updated tool descriptions, and isolated temp `PHAROL_DATA_DIR`.
    *   Register `app/api/config/route.test.ts` and `lib/local-storage.test.ts` explicitly in `package.json:14` `"test"`.

---

### Phase 5 — CLI, Build Staging, Documentation & E2E Tests (Gate: `npm run build:cli && npm run test:cli && npm test && npm run lint`)

#### 31. `lib/cli.ts`, `scripts/stage-cli.cjs`, `packages/cli/tsconfig.build.json` (Modify)

*   **Type / Scope**: CLI Commands, Build Staging Allowlist & TypeScript Build Config.
*   **Proposed Changes**:
    *   `lib/cli.ts`: add `pharol config {show, set <dot.path> <value>, edit, export, import <file>, reset}` (`edit` copies `~/.pharol/config.json` to a temp file, launches `process.env.VISUAL || process.env.EDITOR || (process.platform === 'win32' ? 'notepad' : 'vi')`, validates via `validateProfileForWrite` before atomic overwrite, preserving original on failure with non-zero exit) and per-search flags `--engines`, `--fusion`, `--strategy`, `--tier1` (`--tier1`/`--strategy` scoped to `categories[selectedCategory].aiPool`), `--no-ai`, `--profile <preset|path>` (matching preset names `balanced|zero-ai|max-recall` before filesystem path); update top-level `catch` (`:139`) for `config`; update `:20` help example from `--engines bing,duckduckgo` to `--engines duckduckgo,marginalia`.
    *   `scripts/stage-cli.cjs`: wipe `packages/cli/source`, recursively copy `lib/providers/` and `lib/search/` (excluding `*.test.ts`), copy an explicit CLI-safe root `lib/*.ts` allowlist (`browser-transport`, `cli`, `instant-tools`, `news-service`, `openalex`, `provider-config`, `reader-service`, `search-engine`, `search-types`, `server-cache`, `server-search`—verifying zero staged imports of `web-engines.ts`, `utils.ts`, `local-storage.ts`, `provider-credentials.ts`, `user-provider-headers.ts`, `mcp-tools.ts`, `paper-tools.ts`), and copy `third_party/{searxng,paper-search}/{LICENSE,NOTICE.md}`.
    *   `packages/cli/tsconfig.build.json`: update `"files": ["source/lib/cli.ts"]` to `"include": ["source/lib/**/*.ts"]` once `packages/cli/source` contains only allowlisted relative-import modules.

#### 32. `third_party/searxng/NOTICE.md`, `app/api/README.md`, Route Sub-READMEs, `lib/README.md`, `components/README.md`, `scripts/README.md`, `packages/cli/README.md` (Modify)

*   **Type / Scope**: Architecture, Attribution & Per-Route Documentation Sync.
*   **Proposed Changes**: Update `NOTICE.md` (`lib/providers/web/duckduckgo.ts`), sync `app/api/README.md` + modified per-route READMEs (`app/api/{capabilities,providers,answer,search,news,mcp,reader}/README.md`), and document `lib/providers`, `lib/search`, `Settings` tabs, and `--engines duckduckgo,marginalia` CLI examples across `lib/README.md`, `components/README.md`, `scripts/README.md`, and `packages/cli/README.md`.

#### 33. `scripts/fixtures/cli-fetch.cjs` & `scripts/cli.test.cjs` (Modify)

*   **Type / Scope**: CLI Mock Fixtures & End-to-End Integration Suite.
*   **Proposed Changes**: Isolate `PHAROL_DATA_DIR` and `PHAROL_CONFIG_PATH` using `fs.mkdtempSync`, update mock HTTP fixture endpoints for `keyless-first` Tier 1 providers, and add CLI E2E assertions for `pharol config {show, set, reset}` and `pharol search --fusion rrf --no-ai`.

### Verification Plan

*   **Compilation / Build**: `npx tsc --noEmit`, `npm run build` (confirming zero `node:*` imports in client chunks), `npm run build:cli` (confirming recursive staging and zero-error compilation).
*   **Unit & Integration Suites**: `npm test` (every registered `*.test.ts` passes), `npm run test:cli` (`scripts/cli.test.cjs` passes), `npm run lint` (0 errors).
*   **Concrete Smoke Checks**:
    1.  `pharol search "sqlite wal mode" --json`: verify `engineHealth` contains `<= 5` core `'all'` web/AI engines (`wikipedia`, `duckduckgo`, `marginalia`, `keenable`; no `codeTask` engines), and launch `npm run start` to confirm browser `/api/search` network calls omit `?engines=`.
    2.  Start Next.js server with `KEENABLE_API_KEY=dummy` and send `curl -s "http://localhost:3000/api/search?q=sqlite+wal+mode"` twice: verify response 1 reports `keenable` (`tier: 'keyless'`) and response 2 reports `cacheHit: true`.
    3.  `pharol search "rust tokio spawn" --category code --json`: verify `enginesUsed` includes `parallel`, `github`, `grep-app`, `crates` (`0` `exa` calls, `0` `npm`/`pypi`/`mdn`).
    4.  `pharol search "crispr base editing" --category science --json`: verify `enginesUsed` includes `openalex`, `europepmc`, `crossref`, and `exa`.
    5.  `curl -s "http://localhost:3000/api/news?topic=TECHNOLOGY"` returns `0` AI calls; `curl -s "http://localhost:3000/api/news?q=europe"` hits `tinyfish` primary and writes decoded URLs into `~/.pharol/gnews-url-cache.json`.
    6.  `curl -s -X PUT -H "Origin: http://localhost:3000" -H "Content-Type: application/json" -d '{"fusion":{"method":"consensus"}}' "http://localhost:3000/api/config"` persists `~/.pharol/config.json` and immediately reflects in `pharol config show`.

--------------------------------------------------------------------------------

<!-- Provenance: Indicates initial structural drafting and review resolution via EGM. -->

*Drafted and resolved with EGM*
