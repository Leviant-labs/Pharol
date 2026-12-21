# Pharol operators & engines reference

Complete, drift-tested reference for Pharol search syntax and engine/provider
IDs. Keep this file in sync with `lib/search-engine.ts` (`BANG_SHORTCUTS`,
`BANG_ALIASES`, `REGION_SYNTAX_MAP`, `parseSearchSyntax`) and
`lib/providers/manifest.ts` (`PROVIDER_MANIFEST`) — `packages/plugin/plugin.test.ts`
fails if any bang or provider ID below goes missing.

Operators work the same in the CLI (`pharol search "..."`), the web UI, and
the MCP tool `pharol_search` (`query` argument). Prefer operators over
separate flag plumbing when the user phrases a constraint inline.

## Bangs (`BANG_SHORTCUTS`)

A bang anywhere in the query routes category/engines and is stripped from the
clean query. Canonical bangs:

| Bang | Label | Category | Engines | Section hint | Description |
|---|---|---|---|---|---|
| `!gh` | GitHub | `code` | `github` | `repos` | Search GitHub repositories |
| `!docs` | Docs & MCP | `code` | `parallel`, `exa`, `context7`, `mdn` | `docs` | Search library docs & keyless MCP context |
| `!deepwiki` | Repo Wikis | `code` | `deepwiki`, `github` | `wikis` | Search DeepWiki & Google Code Wiki architecture |
| `!pkg` | Packages | `code` | `npm`, `crates`, `pypi` | `packages` | Search npm, Crates.io, and PyPI registries |
| `!so` | Stack Overflow | `code` | `stackoverflow` | `qa` | Search Stack Overflow Q&A |
| `!hn` | Hacker News | `code` | `hackernews` | `qa` | Search Hacker News discussions |
| `!paper` | Papers | `science` | (all academic + concept overview) | — | Search all academic repositories & concept overview |
| `!arxiv` | arXiv | `science` | `arxiv` | `preprints` | Search arXiv preprints |
| `!dataset` | Datasets | `science` | `datacite`, `openaire` | `datasets` | Search open datasets & software DOIs |
| `!news` | News | `news` | (direct news publishers) | — | Search direct news publishers |
| `!img` | Images | `images` | (Openverse & Wikimedia) | — | Search Openverse & Wikimedia images |
| `!vid` | Videos | `videos` | (YouTube & Internet Archive) | — | Search YouTube & Internet Archive |
| `!wiki` | Wikipedia | `all` | `wikipedia` | — | Search Wikipedia entries |

Bang aliases (`BANG_ALIASES`) resolve to the canonical bang:

| Alias | Canonical |
|---|---|
| `!github` | `!gh` |
| `!sci` | `!paper` |
| `!science` | `!paper` |
| `!scholar` | `!paper` |
| `!images` | `!img` |
| `!videos` | `!vid` |
| `!cwiki` | `!deepwiki` |
| `!codewiki` | `!deepwiki` |
| `!doc` | `!docs` |
| `!context7` | `!docs` |
| `!gitmcp` | `!docs` |
| `!npm` | `!pkg` |
| `!pypi` | `!pkg` |
| `!crates` | `!pkg` |
| `!datasets` | `!dataset` |

Examples: `!gh pharol metasearch`, `!docs react useEffect`, `!paper transformer`,
`!news from:today in:portugal governo`, `!wiki Lisbon`.

## Inline operators

| Operator | Syntax | Behaviour |
|---|---|---|
| Freshness | `from:today`, `from:week`, `from:month`, `from:year` | Restricts results to the freshness window (like `--time-range day\|week\|month\|year`); `from:today` ≈ last day. Combine with `!news` for breaking-news searches. |
| Region (shorthand) | `in:portugal`, `in:pt`, `in:pt-pt`, `in:br`, `in:pt-br`, `in:brasil`, `in:us`, `in:en-us`, `in:uk`, `in:gb`, `in:en-gb`, `in:es`, `in:es-es`, `in:fr`, `in:fr-fr`, `in:de`, `in:de-de`, `in:global`, `in:auto` | Region shorthand resolved through `REGION_SYNTAX_MAP` to a `SearchRegion` (`pt-PT`, `pt-BR`, `en-US`, `en-GB`, `es-ES`, `fr-FR`, `de-DE`, `global`, `auto`). |
| Region (explicit) | `region:pt-PT`, `region:portugal`, `region:us` | Same region map as `in:`; equivalent spelling for scripts that prefer a long key. |
| Language / region | `lang:pt`, `lang:pt-pt`, `lang:portugal`, `lang:br`, `lang:brasil`, `lang:en-us`, `lang:en-gb`, `lang:es`, `lang:fr`, `lang:de` | Parsed by `parseSearchSyntax` (`lang:`/`region:` regex) into `regionOverride`; unknown values are ignored and left in the query text. |
| Region bang | `!pt`, `!portugal`, `!br`, `!brasil`, `!us`, `!uk`, `!gb`, `!es`, `!fr`, `!de` | A leading `!<region>` token (when not a known bang) sets the region override and is stripped, e.g. `!portugal bancos`. |
| Access filter | `access:all`, `access:free`, `access:open-wire` | News source-access filter (`NewsAccessFilter`): `all` keeps everything, `free` drops known subscription-gated publishers, `open-wire` keeps only verified open/free wires. Prefer `access:free` or `access:open-wire` for citable open-access answers. |
| Topic pin | `topic:TOP`, `topic:TECHNOLOGY`, `topic:SCIENCE`, `topic:BUSINESS` | Pins the news wire topic when browsing headlines/searching news; mirrors `--topic` / the MCP `topic` argument. |
| Site restrict | `site:example.com`, `site:rtp.pt` | Keeps only results whose URL contains the host (scheme/trailing slash stripped); the token is removed from the clean query. |
| Filetype | `filetype:pdf`, `ext:pdf`, `filetype:docx` | Keeps only results matching the extension in URL/PDF URL/snippet; `ext:` is an exact alias of `filetype:`. |
| Title match | `intitle:term`, `intitle:"two words"` | Keeps only results whose title contains the term/phrase. |
| Exact phrase | `"quoted words"` | Every quoted phrase must appear (case-insensitive) in title/snippet/URL. |
| Exclusion | `-term`, `-"exclude phrase"` (single-token `-word` today) | Drops results whose title/snippet contain the excluded term. |

Region map (`REGION_SYNTAX_MAP`) in full — key → `SearchRegion`:

```text
auto → auto        global → global     pt → pt-PT        pt-pt → pt-PT
portugal → pt-PT   br → pt-BR          pt-br → pt-BR     brasil → pt-BR
us → en-US         en-us → en-US       uk → en-GB        gb → en-GB
en-gb → en-GB      es → es-ES          es-es → es-ES     fr → fr-FR
fr-fr → fr-FR      de → de-DE          de-de → de-DE
```

Valid `SearchRegion` values: `auto`, `global`, `pt-PT`, `pt-BR`, `en-US`,
`en-GB`, `es-ES`, `fr-FR`, `de-DE`. Valid `TimeRange` values: `all`, `day`,
`week`, `month`, `year` (also expressed inline as `from:today|week|month|year`).

Combined example: `!news from:today in:portugal access:open-wire governo -futebol`
— today's Portuguese open-wire government news, football excluded.

## Engines & providers (`PROVIDER_MANIFEST`)

Every provider `id` below is usable via `--engines <ids>` (CLI) / `engines`
(MCP), `pharol_config` chains, and `tier1`. `Keyless` = works without a key;
`Keyed` = needs a key for full limits (vault env shown). `Explicit only`
providers run only when explicitly requested (bang/engines) to protect quota.

### AI providers

| ID | Label | Categories | Env key | Keyless | Keyed |
|---|---|---|---|---|---|
| `keenable` | Keenable | `all`, `code`, `science`, `news`, `reader` | `KEENABLE_API_KEY` | yes | yes |
| `jina-search` | Jina Search | `all`, `science`, `images` | `JINA_API_KEY` | no | yes |
| `tavily` | Tavily | `all`, `reader` | `TAVILY_API_KEY` | yes | yes |
| `firecrawl` | Firecrawl | `all`, `images`, `reader` | `FIRECRAWL_API_KEY` | yes | yes |
| `exa` | Exa | `all`, `code`, `science`, `news`, `reader` | `EXA_API_KEY` | yes | yes |
| `you` | You.com | `all`, `reader` | `YOU_API_KEY` | yes | yes |
| `parallel` | Parallel | `all`, `code`, `science`, `images`, `reader` | `PARALLEL_API_KEY` | yes | yes |
| `tinyfish` | TinyFish | `all`, `news` | `TINYFISH_API_KEY` | yes | yes |
| `jina-reader` | Jina Reader | `reader` | `JINA_API_KEY` | yes | yes |

### Web providers

| ID | Label | Categories | Env key | Keyless | Keyed |
|---|---|---|---|---|---|
| `duckduckgo` | DuckDuckGo | `all`, `images`, `videos` | — | yes | no |
| `wikipedia` | Wikipedia | `all`, `science`, `reader` | — | yes | no |
| `marginalia` | Marginalia | `all` | `MARGINALIA_API_KEY` | yes | yes |

### Code providers

| ID | Label | Categories | Env key | Keyless | Keyed |
|---|---|---|---|---|---|
| `github` | GitHub | `code`, `reader` | `GITHUB_TOKEN` | yes | yes |
| `stackoverflow` | Stack Overflow | `code` | — | yes | no |
| `grep-app` | grep.app | `code` | — | yes | no |
| `context7` | Context7 | `code` | `CONTEXT7_API_KEY` | yes | yes |
| `deepwiki` | DeepWiki | `code`, `reader` | — (optional `openDeepWikiUrl`) | yes | no |
| `gitmcp` | GitMCP | `code` | — | yes | no |
| `npm` | npm | `code` | — | yes | no |
| `crates` | Crates.io | `code` | — | yes | no |
| `pypi` | PyPI | `code` | — | yes | no |
| `mdn` | MDN Web Docs | `code` | — | yes | no |
| `hackernews` | Hacker News | `code`, `news` | — | yes | no |

### Science providers

| ID | Label | Categories | Env key | Keyless | Keyed | Notes |
|---|---|---|---|---|---|---|
| `openalex` | OpenAlex | `science` | `OPENALEX_API_KEY` | yes | yes | Paper metadata/citation graph backbone |
| `europepmc` | Europe PMC | `science` | — | yes | no | Biomedical full text |
| `crossref` | CrossRef | `science` | — | yes | no | DOI metadata |
| `arxiv` | arXiv | `science`, `reader` | — | yes | no | Preprints (cooldown on 403/429) |
| `semanticscholar` | Semantic Scholar | `science` | `SEMANTIC_SCHOLAR_API_KEY` | yes | yes | Signal-gated |
| `inspire` | INSPIRE-HEP | `science` | — | yes | no | Physics literature |
| `hal` | HAL | `science` | — | yes | no | French/multilingual archive |
| `pubmed` | PubMed | `science` | — | yes | no | Explicit only |
| `openaire` | OpenAIRE | `science` | — | yes | no | Explicit only |
| `datacite` | DataCite | `science` | — | yes | no | Explicit only (`!dataset`) |
| `core` | CORE | `science` | `CORE_API_KEY` | no | yes | Explicit only |

### News providers

| ID | Label | Categories | Env key | Keyless | Keyed | Engine family |
|---|---|---|---|---|---|---|
| `google-news` | Google News | `all`, `news` | — | yes | no | `google-news` |
| `bing-news` | Bing News | `all`, `news` | — | yes | no | `bing-news-index` |
| `duckduckgo-news` | DuckDuckGo News | `news` | — | yes | no | `bing-news-index` (same family as `bing-news` — no inflated consensus) |
| `substack` | Substack | `news` | — | yes | no | `substack` |

### Media providers

| ID | Label | Categories | Env key | Keyless | Keyed |
|---|---|---|---|---|---|
| `openverse` | Openverse | `images` | — | yes | no |
| `wikimedia` | Wikimedia Commons | `images` | — | yes | no |
| `youtube` | YouTube | `videos` | — | yes | no |
| `internet-archive` | Internet Archive | `videos` | — | yes | no |

## Policy flags (CLI flags ↔ MCP arguments)

| Concept | CLI (`pharol search`) | MCP (`pharol_search`) | Values |
|---|---|---|---|
| Fusion | `--fusion` | `fusion` | `rrf`, `consensus`, `weighted`, `recency` |
| AI-pool strategy | `--strategy` | `strategy` | `keyless-first`, `keyed-first`, `keyless-only`, `keyed-only` |
| Zero-AI | `--no-ai` | `noAi: true` | deterministic core engines only |
| Profile preset | `--profile` | `profile` | `balanced`, `zero-ai`, `max-recall` |
| Tier-1 chain | `--tier1` | `tier1` | comma-separated provider IDs (validated against the manifest above) |
| Engines | `--engines` | `engines` | provider IDs above |
| Category | `--category` | `category` | `all`, `images`, `videos`, `news`, `code`, `science` |
| Region | `--region` | `region` | `auto`, `global`, `pt-PT`, `pt-BR`, `en-US`, `en-GB`, `es-ES`, `fr-FR`, `de-DE` |
| Freshness | `--time-range`, `from:` | `timeRange` | `all`, `day`, `week`, `month`, `year` |

Credentials for keyed providers live in the shared local vault
(`~/.pharol/credentials.enc`, managed with `pharol keys`) — never in queries,
MCP arguments, or prompts.
