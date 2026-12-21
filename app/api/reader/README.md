# api/reader

## Overview
Next.js App Router API endpoint that extracts and returns readable webpage content for a given URL using direct HTML/Wikipedia extraction plus the keyless-first external reader cascade.

## Interface
- `[route.ts:GET]` — Exported async `GET(req: NextRequest)` handler reading search param `'url'` (defaulting to `''`) and `requestProviderContext(req)`, returning `NextResponse.json(content)` on success, `{ error: error.message }` (`400`) on `ReaderError` with code `'missing_url'`, or `{ error: 'Unable to render readable content' }` (`500`) on other errors.

## Invariants
- `[route.ts:headers]` — All responses (`200`, `400`, `500`) include `{ 'Cache-Control': 'private, no-store' }`.
- `[route.ts:GET]` — Non-`'missing_url'` errors are masked behind HTTP `500` with static message `'Unable to render readable content'`.
- `[reader-service.ts:readWebpage]` — Resolves Bing/Google News redirect wrappers (backed by `GNewsUrlCache`), checks publisher subscription/schema status (returning `accessBlocked: true` without forwarding paywalled articles to external extractors), and falls back via `executeWithKeylessFirst` across `profile.reader.standardChain` / `jsCloudflareChain` and `profile.reader.tier2Chain`.

## Side Effects
- `[route.ts:GET]` — Invokes `readWebpage(url, requestProviderContext(req))` from `@/lib/reader-service` and `requestProviderContext(req)` from `@/lib/provider-credentials`; no direct I/O or state mutation occurs in `route.ts` itself.

## Verification
- Run: `npm test`
