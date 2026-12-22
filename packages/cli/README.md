# Pharol CLI

Pharol CLI `0.2.1` is a standalone metasearch, reader, academic-paper and MCP
client for Node.js `>=20.18.1`. It needs neither Next.js nor a running Pharol
server. Keep npm optional dependencies enabled: `impit` ships a
platform-native binary for the current OS. Setting
`PHAROL_WEB_TRANSPORT=fetch` uses ordinary `fetch` instead of the default
impersonating transport on supported installs.

```sh
# macOS / Linux (adds ~/.local/bin to PATH if needed)
curl -fsSL https://raw.githubusercontent.com/Leviant-labs/Pharol/main/install.sh | sh

# Windows PowerShell (adds %LOCALAPPDATA%\Pharol\bin to User PATH)
# irm https://raw.githubusercontent.com/Leviant-labs/Pharol/main/install.ps1 | iex

# npm (published registry package)
npm install -g @leviant-labs/pharol-cli
# Or run the MCP server directly:
# npx -y @leviant-labs/pharol-cli mcp
# Or install from the GitHub Release tarball:
# npm install -g https://github.com/Leviant-labs/Pharol/releases/download/v0.2.1/leviant-labs-pharol-cli-0.2.1.tgz

pharol --version
pharol search --json --engines duckduckgo,marginalia "public transport in Lisbon"
pharol search --json --fusion rrf --no-ai "sqlite wal mode"
pharol search --json --profile balanced --strategy keyless-first "rust tokio spawn"
pharol search --json "!news from:today in:portugal governo"
pharol read --format markdown https://en.wikipedia.org/wiki/Lisbon
pharol read --max-chars 8000 --offset 16000 https://example.org/long-page
pharol plugin install claude    # antigravity | claude | opencode | cursor
pharol plugin print-config      # MCP config snippet for manual setup
pharol ui                       # launch the web UI (auto-bootstraps ~/.pharol/web if outside a checkout)
pharol paper search "attention is all you need" --json
pharol keys list --json
pharol config show
pharol mcp   # stdio MCP server (4 tools) for AI clients
```

This package is licensed under **AGPL-3.0-or-later**. See `LICENSE` in this
package (and the upstream project) for the full text. Bundled third-party
notices for SearXNG and Paper Search live under `third_party/`.

## Global options

- `-v`, `--version` — print the CLI version and exit.
- `-h`, `--help` — print usage. `--help` is accepted globally and per command.
- `--verbose` — verbose diagnostics on stderr (JSON stdout stays clean).
- `--json` — where supported, print exactly one JSON document to stdout.

Usage errors exit `2`; command failures exit `1`. Search can return partial
results: inspect `engineHealth` before treating an empty page as "no hits".

## `pharol search`

```text
pharol search [options] <query>
```

Runs privacy-focused metasearch across keyless web/code/science/media engines
plus an optional keyless-first AI pool. Combine flags freely; policy flags are
scoped to the selected category's AI pool unless noted.

| Flag | Values / notes |
|---|---|
| `--category <name>` | `all` (default), `images`, `videos`, `news`, `code`, `science` |
| `--region <name>` | `auto` (default), `global`, `pt-PT`, `pt-BR`, `en-US`, `en-GB`, `es-ES`, `fr-FR`, `de-DE` |
| `--time-range <range>` | `all` (default), `day`, `week`, `month`, `year` |
| `--engines <ids>` | Comma-separated engine/provider IDs, e.g. `duckduckgo,marginalia` or `keenable,exa` |
| `--page <1..10>` | Result page (default `1`) |
| `--limit <n>` | Maximum results to return/emit for the page |
| `--fusion <method>` | `rrf`, `consensus`, `weighted`, `recency` |
| `--strategy <mode>` | `keyless-first`, `keyed-first`, `keyless-only`, `keyed-only` (scoped to the category AI pool) |
| `--tier1 <ids>` | Comma-separated Tier 1 AI provider IDs for the category AI pool |
| `--no-ai` | Disable AI providers for this query (deterministic core-only mode) |
| `--profile <name\|path>` | `balanced`, `zero-ai`, `max-recall`, or an existing local profile JSON file |
| `--topic <name>` | News topic filter where applicable (`TOP`, `TECHNOLOGY`, `SCIENCE`, `BUSINESS`) |
| `--access <mode>` | News access filter (`all`, `free`, `open-wire`) |

### Inline query operators

Operators can appear anywhere in the query text and usually work in both the
CLI and the MCP `pharol_search` tool:

- `!bang` shortcuts: `!gh`, `!docs`, `!deepwiki`, `!pkg`, `!so`, `!hn`,
  `!paper`, `!arxiv`, `!dataset`, `!news`, `!img`, `!vid`, `!wiki`
  (see the plugin skill reference for aliases such as `!github`, `!sci`,
  `!scholar`, `!cwiki`, `!codewiki`, `!npm`, `!pypi`).
- `from:today` / `from:week` / `from:month` / `from:year` — freshness window,
  equivalent to `--time-range`. Example: `!news from:today in:portugal`.
- `in:portugal`, `in:pt`, `in:us`, `in:uk`, `in:br`, `in:es`, `in:fr`, `in:de`
  — region shorthand (same map as `region:`/`lang:`).
- `region:<value>` / `lang:<value>` — explicit region, e.g.
  `region:pt-PT`, `lang:portugal`, `lang:brasil`.
- `access:free` / `access:open-wire` / `access:all` — news source-access
  filter; prefer `free` or `open-wire` for open-access-only answers.
- `topic:<name>` — news topic pin, e.g. `topic:TECHNOLOGY`.
- `site:<domain>` — restrict to a site/host suffix.
- `filetype:<ext>` / `ext:<ext>` — restrict by file extension, e.g.
  `filetype:pdf`.
- `intitle:<term>` / `intitle:"<phrase>"` — title match.
- `"exact phrase"` — exact-phrase match.
- `-exclude` / `-"exclude phrase"` — exclude a term.

Examples:

```sh
pharol search --json "!news from:today in:portugal banca central"
pharol search --json "!docs react useEffect cleanup"
pharol search --json "!gh pharol metasearch"
pharol search --json --category science "10.1038/nature12373 filetype:pdf"
pharol search --json 'intitle:"wal mode" sqlite -draft'
```

With `--json`, stdout is a single `SearchResponse` document (`query`,
`parsedQuery`, optional `warnings`, `results`, `enginesUsed`,
`engineHealth`, optional knowledge/concept boxes). `parsedQuery` echoes how
the query was understood (clean query, bang, freshness/region/news
overrides, site/filetype/title/phrase/exclusion terms); check it — and any
`warnings` about dropped or rewritten operators — before trusting
surprising results. Prefer concise natural keywords plus `!bangs` /
`from:` / `in:`; avoid unnecessary `OR` chains.
Without `--json`, results print as a human-readable title/URL list.

## `pharol read`

```text
pharol read [--format markdown|text|json] [--json] [--max-chars <n>] [--offset <n>] <url>
pharol read --json <url>          # legacy alias of --format json
```

`--max-chars <n>` bounds the returned text (default `16000`); when the
Markdown frontmatter reports `truncated: true`, page through the rest with
`--offset <nextOffset>`. The YAML frontmatter (`extractor`, `access`,
`accessBlocked`, `chars`, `truncated`, `nextOffset`) describes how the page
was obtained and where the next chunk starts. The MCP twin `pharol_read`
also accepts `urls: [...]` to batch-read 1..5 URLs in one call, with the
same `maxChars`/`offset` pagination per document.

Extracts readable content from a public `http(s)://` URL (credentials in the
URL are rejected) using Wikipedia/arXiv/DeepWiki/GitHub shortcuts when
applicable, then readability/HTML parsing, then keyless-first reader fallbacks.
Formats:

- `markdown` — readable Markdown (headings, paragraphs, lists, code).
- `text` — plain text title + paragraphs.
- `json` — structured reader document (`title`, `paragraphs`, `blocks`,
  `extractor`, `accessType`, …).

Prefer `pharol_read`/`pharol read` after search to verify a claim before
citing it; cite the original URL, not the search snippet.

## `pharol paper`

```text
pharol paper search <query> [--json] [--sources fast|fastest|all|<ids>] [--max-results <n>] [--page <n>]
pharol paper get <doi|openalex-id> [--json]
pharol paper fulltext <doi|openalex-id> [--json]
pharol paper citing <doi|openalex-id> [--json] [--max-results <n>] [--max-pages <n>]
pharol paper referenced <doi|openalex-id> [--json] [--max-results <n>] [--max-pages <n>]
pharol paper status [--json]
```

Academic-paper workflows backed by OpenAlex (metadata, references, citation
graph) plus canonical open-access full-text retrieval:

- `search` — deduplicated scholarly search. `--sources` presets: `fast`
  (OpenAlex, Crossref, arXiv, PubMed, Europe PMC), `fastest` (OpenAlex +
  Crossref), `all`, or an explicit comma-separated source list.
- `get` — resolve an exact DOI or OpenAlex work ID/URL to metadata and
  separately identified open-access landing-page/PDF URLs. Titles are not
  accepted as identifiers.
- `fulltext` — retrieve bounded open-repository full text (PMC/arXiv HTML)
  when available; otherwise reports unavailability explicitly and preserves
  indexed OA links.
- `citing` / `referenced` — one-hop citation graph in each direction,
  citation-count ordered, with explicit truncation/pagination metadata.
- `status` — OpenAlex quota/key status without revealing credentials.

## `pharol keys`

```text
pharol keys list [--json]
pharol keys set <provider> [--stdin]
pharol keys remove <provider>
pharol keys clear
pharol keys import-env
```

Manages the shared local credential vault used by the CLI, the MCP server,
and the web app on this machine:

- `list` — show configured/missing providers. With `--json`, emits masked
  status only; raw secrets are **never** printed.
- `set <provider>` — store one provider key via a hidden prompt (or pipe it
  with `--stdin`), e.g. `pharol keys set tavily`. Never pass a secret as a
  command-line argument (argv) — it would leak into shell history / process
  lists — and never paste keys into MCP prompts or chat. Prefer running
  this yourself in a terminal.
- `remove <provider>` — delete one stored key.
- `clear` — delete all stored keys.
- `import-env` — import recognised `*_API_KEY` / `GITHUB_TOKEN` environment
  variables into the vault.

Providers include `keenable`, `tavily`, `exa`, `parallel`, `firecrawl`,
`you`, `tinyfish`, `jina`, `marginalia`, `github`, `context7`, `openalex`,
`semanticscholar`, and `core`. Most engines also work keylessly; keys only
raise limits/priority. See the plugin skill reference for the full engine list.

### Shared vault & trust boundary

Credentials live in `~/.pharol/credentials.enc` (override the data home with
`PHAROL_DATA_DIR`). The vault is shared by `pharol`, `pharol mcp`, and the web
app so a key saved once is available everywhere locally — the MCP server reads
the vault itself and never accepts raw keys as tool arguments.

`PHAROL_CREDENTIAL_STORE_MODE` selects the store:

- `auto` (default) — encrypted vault when the platform supports it, otherwise
  cookie/local fallback as appropriate for the host.
- `local` — force the local encrypted vault.
- `cookie-only` — never write the local vault; rely on environment/cookie
  credentials only (useful in locked-down or ephemeral environments).

> **Windows NTFS ACL trust boundary:** on Windows the vault relies on the
> per-user NTFS ACLs of `%USERPROFILE%\.pharol\credentials.enc`. Pharol works
> best when that folder is accessible only to your Windows account. If the
> profile directory is shared, redirected to a network share, or ACLs are
> loosened by group policy, treat `cookie-only` mode (or OS-level keychain
>hygiene) as the safer default and rotate any exposed keys.

Provider keys may also be supplied via environment variables such as
`TAVILY_API_KEY`, `FIRECRAWL_API_KEY`, `KEENABLE_API_KEY`, `YOU_API_KEY`, and
`MARGINALIA_API_KEY`; `pharol keys import-env` copies them into the vault.

## `pharol config`

```text
pharol config show [--json]
pharol config set <dot.path> <value> [--json]
pharol config edit
pharol config export [--json]
pharol config import <file> [--json]
pharol config reset [--json]
```

Reads and updates `~/.pharol/config.json` (or `PHAROL_CONFIG_PATH` /
`PHAROL_DATA_DIR`) without needing a server:

- `show` / `export` — print the active search profile JSON (includes
  `fusion.method`, category engines, AI-pool chains, reader/news settings).
- `set <dot.path> <value>` — validate and persist one field, e.g.
  `pharol config set fusion.method consensus`.
- `edit` — copy the profile to a temp file, open `$VISUAL`/`$EDITOR`,
  validate on save, and abort cleanly (preserving the original) on failure.
- `import <file>` — validate a JSON profile file before atomically replacing
  the saved profile.
- `reset` — restore the default profile.

The same profile backs `pharol_search` policy defaults; per-call `fusion`,
`strategy`, `noAi`, `profile`, and `tier1` arguments override it for one
request only.

## `pharol mcp`

```sh
pharol mcp   # stdio MCP server — usually launched by your AI client, not by hand
```

Starts the compact stdio MCP server exposing exactly four tools:
`pharol_search`, `pharol_read`, `pharol_paper`, and `pharol_config`. AI
clients (Antigravity, Claude Code/Desktop, OpenCode, Cursor) launch it via
`npx -y @leviant-labs/pharol-cli mcp` using the plugin's `mcp_config.json`.
It speaks newline-delimited JSON-RPC 2.0 (`initialize`,
`notifications/initialized`, `tools/list`, `tools/call`) and exits `0` when
stdin closes. Keys are read from the shared vault/environment by the server
process — never pass raw API keys as MCP arguments.

Tool-to-CLI mapping:

| MCP tool | CLI equivalent |
|---|---|
| `pharol_search { query, category?, region?, timeRange?, engines?, fusion?, strategy?, noAi?, profile?, tier1?, page?, limit?, access?, topic? }` | `pharol search --json ...` |
| `pharol_read { url \| urls: [1..5 urls], maxChars?, offset? }` | `pharol read --format markdown [--max-chars <n>] [--offset <n>] <url>` |
| `pharol_paper { action: search\|get\|fulltext\|citing\|referenced\|status, ... }` | `pharol paper <action> ...` |
| `pharol_config { action: show }` | `pharol config show` |

## `pharol plugin`

```sh
pharol plugin install antigravity   # or: claude | opencode | cursor
pharol plugin print-config          # print the MCP config snippet for manual setup
```

The npm tarball bundles the plugin under `plugin/` (`plugin.json`,
`mcp_config.json`, skill + rules). `plugin install <host>` registers the
stdio MCP server (and installs the skill/rules where the host supports
them) for Antigravity, Claude, OpenCode, or Cursor; `plugin print-config`
prints the equivalent `npx -y @leviant-labs/pharol-cli mcp` registration for
pasting into host settings by hand. Restart the client afterwards so the
four tools appear.

## `pharol ui`

```sh
pharol ui                                   # launch on http://localhost:3000 and open browser
pharol ui --port 3001 --no-open             # custom port, headless
pharol ui --dev                             # Next.js dev mode (clears stale prod .next first)
pharol ui --dir /path/to/Pharol             # run from a specific checkout
pharol ui --rebuild                         # force a fresh production standalone build
pharol ui --update                          # pull latest main when using ~/.pharol/web
pharol ui --dry-run --json                  # inspect resolved appDir, mode, and URL
```

`pharol ui` resolves the web app in order: `--dir`, `PHAROL_WEB_DIR`, a Pharol
checkout walking up from the current directory, the repo containing the CLI, or
a managed shallow clone at `~/.pharol/web` (requires `git`). Production mode
runs Next.js standalone `server.js` after syncing `.next/static` and `public/`.
If Pharol is already serving `/api/capabilities` on the target host and port,
`pharol ui` prints the URL, opens the browser (unless `--no-open`), and exits `0`.

## Environment

- `PHAROL_DATA_DIR` — data home (default `~/.pharol`); vault, config, and managed `web/` checkout live here.
- `PHAROL_WEB_DIR` — explicit path to a Pharol web app checkout for `pharol ui`.
- `PHAROL_CONFIG_PATH` — explicit config file path.
- `PHAROL_CREDENTIAL_STORE_MODE=auto|local|cookie-only` — credential store mode.
- `PHAROL_WEB_TRANSPORT=fetch` — use plain `fetch` instead of `impit`.
- Provider keys: `KEENABLE_API_KEY`, `TAVILY_API_KEY`, `EXA_API_KEY`,
  `PARALLEL_API_KEY`, `FIRECRAWL_API_KEY`, `YOU_API_KEY`, `TINYFISH_API_KEY`,
  `JINA_API_KEY`, `MARGINALIA_API_KEY`, `GITHUB_TOKEN`, `CONTEXT7_API_KEY`,
  `OPENALEX_API_KEY`, `SEMANTIC_SCHOLAR_API_KEY`, `CORE_API_KEY`.

## Rebuilding from source

The published tarball includes `dist/`, the staged TypeScript `source/`, the
bundled `plugin/`, the build config, `LICENSE`, `README.md`, and third-party
notices so the binary can be rebuilt offline:

```sh
npm install --include=dev
npm run build
```

## License

AGPL-3.0-or-later. Pharol is free software: you can redistribute it and/or
modify it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the License,
or (at your option) any later version. See `LICENSE` for the full text.
