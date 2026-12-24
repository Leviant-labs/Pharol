---
name: pharol
description: "Use the Pharol MCP tools pharol_search, pharol_read, pharol_paper and pharol_config (or the matching pharol CLI) for privacy-focused web, code, news, media and academic search with bangs, inline operators, open-access filters and citation graphs."
---

# Pharol — metasearch, reader, papers & config

Pharol gives an AI client one compact, local, privacy-focused search stack:
web/code/news/media metasearch, clean page reading, academic papers with a
citation graph, and the active search profile — all keyless-first, with an
optional keyed AI pool from a shared local vault. Prefer these tools over
generic web search whenever current, citable, or operator-scoped results
matter. Full operator/engine tables: `references/operators-and-engines.md`.

## The 4 MCP tools (and their CLI twins)

| MCP tool | CLI equivalent | Use it when |
|---|---|---|
| `pharol_search` | `pharol search --json ...` | Finding current web, code, news, image, video or science results; any `!bang` / inline-operator query |
| `pharol_read` | `pharol read --format markdown <url>` | Verifying a specific page/doc/repo/paper before citing it; turning a URL into clean Markdown |
| `pharol_paper` | `pharol paper search\|get\|fulltext\|citing\|referenced\|status` | Scholarly search by topic, resolving a DOI/OpenAlex ID, open-access fulltext, citation graph walks |
| `pharol_config` | `pharol config show` | Inspecting the active profile (`fusion.method`, engines, AI-pool chains) before tuning policy |

Global CLI only: `pharol --version` / `-v`, `pharol --verbose`,
`pharol keys list|set|remove|clear|import-env`, and `pharol mcp` (the stdio
server itself, normally launched by the MCP client). There is no
`pharol_keys` MCP tool by design — see Secret safety.

## Decision table

| User intent | First call | Then |
|---|---|---|
| Today's headlines in a country/region | `pharol_search` with `!news from:today in:<place>` (`access:open-wire` to stay citable) | `pharol_read` the top 1–3 publisher URLs; cite them |
| Library/API docs, framework how-to | `pharol_search` with `!docs <query>` | `pharol_read` the best doc page |
| Repos, packages, Q&A, code examples | `pharol_search` with `!gh`, `!pkg`, `!so`, `!hn` or `category:"code"` | `pharol_read` the repo/doc URL |
| General fact / current affairs | `pharol_search` (category `all`), add `in:`/`region:` if localised | `pharol_read` to verify; `!wiki` for encyclopaedia facts |
| Images / videos | `pharol_search` with `!img` / `!vid` or `category:"images"\|"videos"` | cite the media page URL |
| Paper by topic/seeds | `pharol_paper` `action:"search"` | `pharol_paper` `action:"get"` → `citing`/`referenced` → `fulltext` |
| "What does this DOI say / cite / get cited by?" | `pharol_paper` `action:"get"` with the exact DOI/OpenAlex ID | `citing` + `referenced` + `fulltext` (see workflow) |
| Page content behind a search snippet | `pharol_read { url }` | quote from the extracted Markdown, citing the URL |
| Read/compare several pages at once | `pharol_read { urls: [u1, u2, …] }` (1..5 URLs) | one document per URL; then page long docs with `maxChars`/`offset` |
| "Which engines/fusion are active?" | `pharol_config { action:"show" }` | adjust per-call policy on the next search instead of editing files |

Rules of thumb: search first, read second, cite URLs always. Snippets are
leads, not evidence — read the page before asserting its content.

## `pharol_search` — syntax that does the routing for you

Bangs: `!gh` (GitHub), `!docs` (docs/MCP), `!deepwiki`, `!pkg` (npm/Crates/PyPI),
`!so` (Stack Overflow), `!hn` (Hacker News), `!paper` (all academia),
`!arxiv`, `!dataset`, `!news`, `!img`, `!vid`, `!wiki`. Aliases include
`!github`, `!scholar`/`!sci`, `!cwiki`/`!codewiki`, `!npm`/`!pypi`.

Inline operators (anywhere in `query`): `from:today|week|month|year`
(freshness), `in:portugal` / `region:<value>` / `lang:<value>` (region),
`access:all|free|open-wire` (news access), `topic:<name>` (news topic),
`site:<domain>`, `filetype:<ext>` / `ext:<ext>`, `intitle:<term>`,
`"exact phrase"`, `-exclude`.

Showcase examples (copy these shapes):

```text
pharol_search { query: "!news from:today in:portugal governo access:open-wire" }
pharol_search { query: "!news from:today in:portugal banca central" }
pharol_search { query: "!docs react useEffect cleanup", category: "code" }
pharol_search { query: "!gh pharol metasearch", category: "code" }
pharol_search { query: "sqlite wal mode intitle:\"wal\"", fusion: "rrf", noAi: true }
pharol_search { query: "\"attention is all you need\"", category: "science" }
```

CLI equivalents: `pharol search --json "!news from:today in:portugal ..."`,
`pharol search --json --category code "!docs react useEffect"`.

### Policy flags (`pharol_search` arguments ↔ `pharol search` flags)

| MCP argument | CLI flag | Values | Guidance |
|---|---|---|---|
| `fusion` | `--fusion` | `rrf`, `consensus`, `weighted`, `recency` | Default `rrf`. `consensus` when cross-engine agreement matters; `recency` for news-doing-now queries |
| `strategy` | `--strategy` | `keyless-first`, `keyed-first`, `keyless-only`, `keyed-only` | Default `keyless-first`; `keyless-only` for reproducible/privacy-strict runs. Scoped to the category AI pool |
| `noAi` | `--no-ai` | boolean | `true` = deterministic core engines only (docs/tests/benchmarks) |
| `profile` | `--profile` | `balanced`, `zero-ai`, `max-recall` | Preset profiles; `zero-ai` ≈ `noAi` everywhere |
| `tier1` | `--tier1` | provider IDs, e.g. `["keenable","exa"]` | Pin the Tier-1 AI chain for this call (validated IDs only) |
| `engines` | `--engines` | provider IDs | Bypass gating with an explicit engine list |
| `category` / `region` / `timeRange` / `page` / `limit` | `--category` / `--region` / `--time-range` / `--page` / `--limit` | see reference | Prefer the inline `!bang`/`in:`/`from:` forms when the user already phrased them |

Check `engineHealth` in the response before concluding "no results": an
empty page with `error`/`timeout`/`cooldown` health means retry/narrow, not
absence. Inspect the active defaults first with
`pharol_config { action: "show" }` (CLI: `pharol config show`, look at
`fusion.method`).

### Response echo: `parsedQuery` & `warnings`

Every `pharol_search` response echoes the parsed form of your query as
`parsedQuery` (raw/clean query plus the recognised bang, `timeRange`,
region/news overrides, `site`, `filetype`, title/exact-phrase and excluded
terms) and may add `warnings` when an operator was dropped, rewritten, or
looked ambiguous. Glance at `parsedQuery.cleanQuery` + `warnings` before
trusting surprising results — if the echo does not match the user's intent,
fix the query (usually by simplifying it) and search again.

Query-crafting tip: prefer concise natural keywords plus `!bangs` /
`from:` / `in:` operators; avoid unnecessary `OR` chains — the fusion
ranking handles synonym/expansion coverage better than hand-built boolean
queries, and long `OR` chains mostly add noise.

## `pharol_read` — Markdown workflow

1. Take the exact result URL from `pharol_search` (or a user-supplied
   `http(s)://` URL; embedded credentials are rejected — strip them).
2. Call `pharol_read { url }` (CLI: `pharol read --format markdown <url>`;
   `--format text|json` also available). Wikipedia/arXiv/DeepWiki/GitHub URLs
   resolve through dedicated extractors; other pages go readability →
   keyless-first reader fallbacks, respecting subscription gates transparently.
3. Ground claims in the returned title/paragraphs/blocks only. If
   `accessBlocked`/`isFallback` is set, say the direct text was unavailable
   and cite a reachable open-access alternative instead of inventing content.
4. Cite the original URL (and `resolvedUrl` when present) in the answer.

### Batch reading, size caps & pagination

- **Batch:** `pharol_read { urls: ["https://…/a", "https://…/b"] }` reads
  1..5 URLs in one call and returns one document per URL, so you can verify
  several top hits without five round-trips. Prefer batching over sequential
  single reads when comparing sources.
- **Size cap:** `maxChars` (default `16000`) bounds how much Markdown one
  call returns, keeping long pages from flooding the context window.
- **Pagination:** when a document is truncated, re-call with
  `offset: <nextOffset>` (and the same `maxChars`) to continue where the
  previous chunk stopped. CLI equivalents: `pharol read --max-chars <n>
  --offset <n> <url>`.

### YAML frontmatter on Markdown output

Markdown output starts with a small YAML frontmatter block describing how
the page was obtained: `extractor` (which extractor served it), `access`
(the page's access type) and `accessBlocked` (whether the direct text was
gated/unavailable), plus `chars` (characters returned in this chunk),
`truncated` (whether more remains) and `nextOffset` (pass as `offset` for
the next chunk; absent/false when the document is complete). Read the
frontmatter before quoting — `accessBlocked: true` means cite an accessible
alternative instead of the blocked page.

## `pharol_paper` — citation-graph workflow

`pharol_paper` actions mirror `pharol paper <action>`:
`search` · `get` · `fulltext` · `citing` · `referenced` · `status`.

1. **Find**: `pharol_paper { action: "search", query: "..." }` (CLI
   `pharol paper search ... --json`). `sources` presets: `fast` (OpenAlex,
   Crossref, arXiv, PubMed, Europe PMC), `fastest`, `all`, or explicit IDs.
2. **Resolve**: pick a DOI or OpenAlex work ID/URL from the results (exact
   identifiers only — paper titles are rejected), then
   `pharol_paper { action: "get", identifier: "10.xxx/..." }`.
3. **Walk the graph**: `action: "citing"` for papers citing it,
   `action: "referenced"` for its bibliography — one hop each,
   citation-count ordered, with `truncated`/`stop_reason` made explicit.
   Chain hops deliberately (resolve → citing → get) instead of guessing.
4. **Read**: `action: "fulltext"` fetches bounded open-access repository text
   (PMC/arXiv) when indexed; when unavailable it reports that plainly and
   keeps the OA landing/PDF links from `get` — cite those, never hallucinate
   fulltext. `action: "status"` shows OpenAlex quota/key status safely.

## Installing the plugin into an AI client (CLI only)

The published CLI bundles this plugin, so a user can wire Pharol into their
client from a terminal instead of hand-copying config:

```sh
pharol plugin install antigravity     # or: claude | opencode | cursor
pharol plugin print-config             # print the MCP config snippet for manual setup
```

`pharol plugin install <host>` writes the host's MCP registration (and
skill/rules where the host supports them); `pharol plugin print-config`
prints the same stdio config (`npx -y @leviant-labs/pharol-cli mcp`) for
pasting into host settings. Restart the client afterwards so the four MCP
tools appear. This is a CLI-only flow — there is intentionally no
`pharol_plugin` MCP tool.

## Secret safety (non-negotiable)

Provider keys live in the **shared vault** (`~/.pharol/credentials.enc`,
managed only via `pharol keys list|set|remove|clear|import-env` or env vars
such as `TAVILY_API_KEY`). The MCP server reads the vault itself.

- **Never** put a raw API key, token, or secret in an MCP argument, a
  `pharol_search` query, a prompt, or a chat message.
- Never print/store keys returned by any tool — `pharol keys list --json`
  and `pharol_config` only ever show masked/configured status.
- If a needed key is missing, tell the user to run
  `pharol keys set <provider>` (hidden prompt, or `--stdin` piped input —
  never pass a secret as a command-line argument / argv) or set the env var +
  `pharol keys import-env` in their own terminal, then retry. Keyless
  engines still cover most queries.

## CLI quick reference

```sh
pharol --version                 # -v works too
pharol search --json --no-ai "query"          # deterministic core-only
pharol search --json "!news from:today in:portugal ..."
pharol read --format markdown https://example.org/page
pharol read --max-chars 8000 --offset 16000 https://example.org/long-page   # next chunk
pharol plugin install claude          # antigravity | claude | opencode | cursor
pharol plugin print-config            # MCP config snippet for manual setup
pharol paper search "topic" --json
pharol paper citing 10.1038/nature12373 --json
pharol keys list --json          # masked status, never raw secrets
pharol config show               # profile JSON incl. fusion.method
pharol mcp                       # stdio MCP server (launched by the client)
```

See `references/operators-and-engines.md` for every bang, inline operator
(`from:`, `in:`, `region:`, `lang:`, `access:`, `topic:`, `site:`,
`filetype:`, `ext:`, `intitle:`, `-exclude`, `"exact"`) and engine/provider ID.
