# api/search

## Overview
Next.js App Router API endpoint for synchronous metasearch, returning aggregated search results as JSON with fail-closed validation on per-request policy overrides, and grouping the streaming SSE variant under `./stream/README.md`.

## Interface
- `[route.ts:GET]` — Exported async `GET(req: NextRequest)` handler returning `NextResponse.json(result)` (or HTTP `400` JSON on invalid policy overrides) from query parameters (`q`, `category`, `engines`, `page`, `timeRange`, `region`, `lang`, plus policy overrides `fusion`, `strategy`, `tier1`, `noAi`, `profile`) and request headers (`accept-language`, provider context via `requestProviderContext(req)`).
- [stream](./stream/README.md) — SSE streaming metasearch endpoint (`[stream/route.ts:GET]`) emitting `'batch'`, `'done'`, and `'error'` events.

## Invariants
- `[route.ts:GET]` — Validates `fusion`, `strategy`, `tier1`, `noAi`, and `profile` via `parsePolicyOverridesFromParams(searchParams)` before running search, failing closed with HTTP `400` and `Cache-Control: private, no-store` on invalid values.
- `[route.ts:GET]` — Defaults `rawQuery` to `''`, `category` to `'all'`, `timeRange` to `'all'`, `region` to `'auto'`, and `page` to `1` if `!Number.isFinite(page)`.
- `[route.ts:GET]` — Success response headers always set `Cache-Control: private, no-store` and `Vary: Cookie`.

## Side Effects
- `[route.ts:GET]` — Calls `runMetasearch(...)` with parsed query parameters, `policyOverrides`, and `requestProviderContext(req)`.

## Verification
- Run: `npm test`
