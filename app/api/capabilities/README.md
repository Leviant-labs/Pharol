# api/capabilities

## Overview
Next.js App Router API endpoint that exposes manifest-derived server environment key activation flags, live keyless cooldown snapshots, and discovery metadata for the MCP and OpenSearch endpoints.

## Interface
- `[route.ts:GET]` — Exported async `GET()` handler returning `NextResponse.json` with `envKeysActive` (boolean flags derived from `getCapabilitiesEnvMap()` in `lib/providers/manifest.ts`—including `EXA_API_KEY`, `PARALLEL_API_KEY`, `TAVILY_API_KEY`, `FIRECRAWL_API_KEY`, `KEENABLE_API_KEY`, `TINYFISH_API_KEY`, `YOU_API_KEY`, `MARGINALIA_API_KEY`, `JINA_API_KEY`, `CONTEXT7_API_KEY`, `SEMANTIC_SCHOLAR_API_KEY`, `CORE_API_KEY`, `OPENALEX_API_KEY`, `GITHUB_TOKEN`—plus `GEMINI_API_KEY`), `keylessStatus` (`snapshotKeylessStatus()`), `mcpEndpoint` (`'/api/mcp'`), `openSearchUrl` (`'/opensearch.xml'`), and `searchTemplate` (`'/?q={searchTerms}'`).

## Invariants
- None

## Side Effects
- `[route.ts:GET]` — Reads `process.env` presence flags for manifest env keys and `GEMINI_API_KEY`, and reads runtime cooldown state via `snapshotKeylessStatus()`.

## Verification
- Run: `npm test`
