# Pharol CLI

Standalone metasearch and profile CLI for Node.js 20.18.1+. Requires neither Next.js nor a Pharol server. Keep npm optional dependencies enabled: `impit` uses a platform-native binary. Setting `PHAROL_WEB_TRANSPORT=fetch` uses ordinary fetch instead of the default impersonating transport on supported installs.

```sh
npm install -g ./leviant-labs-pharol-cli-0.1.1.tgz
pharol search --json --engines duckduckgo,marginalia "public transport in Lisbon"
pharol search --json --fusion rrf --no-ai "sqlite wal mode"
pharol search --json --profile balanced --strategy keyless-first "rust tokio spawn"
pharol read --json https://en.wikipedia.org/wiki/Lisbon
pharol config show
pharol config set fusion.method consensus
```

## Commands & Policy Flags
- `pharol search [options] <query>`: Runs metasearch with optional overrides:
  - `--category <name>` (`all`, `images`, `videos`, `news`, `code`, `science`)
  - `--region <name>` (`auto`, `global`, `pt-PT`, `pt-BR`, `en-US`, `en-GB`, `es-ES`, `fr-FR`, `de-DE`)
  - `--time-range <range>` (`all`, `day`, `week`, `month`, `year`)
  - `--engines <ids>` (comma-separated engine IDs, e.g. `duckduckgo,marginalia`)
  - `--page <1..10>`
  - `--fusion <method>` (`rrf`, `consensus`, `weighted`, `recency`)
  - `--strategy <mode>` (`keyless-first`, `keyed-first`, `keyless-only`, `keyed-only`, scoped to the category's AI pool)
  - `--tier1 <ids>` (comma-separated Tier 1 AI provider IDs for the category's AI pool)
  - `--no-ai` (disable AI providers for the query)
  - `--profile <name|path>` (`balanced`, `zero-ai`, `max-recall`, or a local profile JSON file)
- `pharol read [--json] <url>`: Extracts readable content from a public `http(s)://` URL using the shared reader pipeline.
- `pharol config <show|set|edit|export|import|reset>`: Reads and updates `~/.pharol/config.json` (or `PHAROL_CONFIG_PATH`):
  - `show` / `export`: Print the active search profile JSON.
  - `set <dot.path> <value>`: Validate and persist a dot-delimited field update (e.g. `pharol config set news.region pt-PT`).
  - `edit`: Copy the active profile to a temporary file, open `$VISUAL`/`$EDITOR`, validate on save, and abort cleanly if validation fails.
  - `import <file>`: Validate a JSON profile file before atomically replacing the saved profile.
  - `reset`: Restore the default profile.

Use `pharol --help` for full option summaries. Provider keys are optional and read from environment variables such as `TAVILY_API_KEY`, `FIRECRAWL_API_KEY`, `KEENABLE_API_KEY`, `YOU_API_KEY`, and `MARGINALIA_API_KEY`. `--json` writes one JSON document to stdout. Search can return partial results; inspect `engineHealth`. Usage errors exit `2`, and command failures exit `1`.

This tarball does not include a standalone MCP server. It includes the TypeScript used to build the CLI, the build configuration, and the SearXNG and Paper Search license notices. In an extracted package, `npm install --include=dev` followed by `npm run build` rebuilds the binary from the included source.
