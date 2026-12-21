# api/search/stream

## Overview
Next.js App Router API endpoint that streams metasearch result batches over Server-Sent Events (SSE) as upstream engines complete, with fail-closed validation on per-request policy overrides.

## Interface
- `[route.ts:dynamic]` — Exported Next.js route segment config set to `'force-dynamic'`.
- `[route.ts:GET]` — Exported async `GET(req: NextRequest)` handler validating `fusion`, `strategy`, `tier1`, `noAi`, and `profile` via `parsePolicyOverridesFromParams(searchParams)` (returning HTTP `400` JSON on invalid values) and returning a Server-Sent Events `Response` (`Content-Type: text/event-stream; charset=utf-8`, `Cache-Control: private, no-store, no-transform`, `Connection: keep-alive`) backed by a `ReadableStream`.

## Invariants
- `[route.ts:GET]` — Rejects invalid `fusion`, `strategy`, `tier1`, `noAi`, or `profile` parameters with HTTP `400` before opening the SSE stream.
- `[route.ts:GET]` — Query parameter defaults: `q` -> `''` (trimmed), `category` -> `'all'`, `page` -> `1` when missing or `!Number.isFinite(page)`, `timeRange` -> `'all'`, `region` -> `'auto'`, `acceptLanguage` -> `searchParams.get('lang') || req.headers.get('accept-language') || undefined`.
- `[route.ts:sendEvent]` — SSE messages are encoded as `'event: <event>\ndata: <JSON>\n\n'` and skipped if `closed` is `true`; enqueue failures set `closed = true`.
- `[route.ts:GET]` — Stream cleanup in `finally` sets `closed = true` and calls `controller.close()` if not already closed.

## Side Effects
- `[route.ts:GET]` — Calls `requestProviderContext(req)` and `runMetasearch(...)` (with `policyOverrides`) to execute metasearch.
- `[route.ts:GET]` — Enqueues `'batch'`, `'done'`, or `'error'` SSE events to the `ReadableStream` controller and closes the stream upon completion or failure.

## Verification
- Run: `npm test`
