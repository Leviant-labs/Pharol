# Scripts

## Overview
Build, staging, offline HTTP fixtures, and end-to-end tests for the standalone `@leviant-labs/pharol-cli` package.

## Interface
- `[stage-cli.cjs]` — Standalone CommonJS staging script that wipes `packages/cli/source`, copies `lib/providers/` and `lib/search/` recursively (excluding `*.test.ts`), stages an explicit 11-file root `lib/*.ts` allowlist (`browser-transport`, `cli`, `instant-tools`, `news-service`, `openalex`, `provider-config`, `reader-service`, `search-engine`, `search-types`, `server-cache`, `server-search`), verifies zero `@/` aliases or forbidden root imports, and copies `third_party/{searxng,paper-search}/{LICENSE,NOTICE.md}`.
- `[fixtures/cli-fetch.cjs]` — Node `--require` preload mocking `globalThis.fetch` for offline CLI E2E runs (`duckduckgo`, `marginalia`, `wikipedia`, `keenable` keyless MCP, `tavily` keyless + keyed, `firecrawl` keyed reader, and direct article HTML), while asserting Next.js/React modules remain unresolvable when `PHAROL_TEST_ISOLATED === '1'`.
- `[cli.test.cjs]` — Node `node:test` CLI E2E suite running compiled `packages/cli/dist/cli.js` in an isolated temp `PHAROL_DATA_DIR` / `PHAROL_CONFIG_PATH` to cover `--help`, usage errors (exit `2`), parallel JSON search, `--fusion rrf --no-ai`, keyless Tier 1 MCP search, `pharol config {show,set,export,import,edit,reset}`, and `pharol read`.

## Side Effects
- `[stage-cli.cjs]` — Deletes `packages/cli/source`, recreates staged directories under `packages/cli/source/lib` and `packages/cli/third_party`, and copies TypeScript/license files cleanly.

## Verification
- Run: `npm run test:cli`
