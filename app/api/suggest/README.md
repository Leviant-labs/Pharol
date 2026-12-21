# api/suggest

## Overview
Next.js App Router API endpoint providing query autocomplete suggestions via DuckDuckGo with a Wikipedia OpenSearch fallback, supporting both JSON and OpenSearch suggestion formats.

## Interface
- `[route.ts:GET]` — Exported async `GET(req: NextRequest)` handler accepting query parameters `q`, `format` (`'opensearch'` or default), `region` (`SearchRegion`, defaults to `'auto'`), and `lang` (falls back to `'accept-language'` header); returns `NextResponse.json([query, suggestions])` when `format === 'opensearch'` or `NextResponse.json({ suggestions })` otherwise.

## Invariants
- `[route.ts:GET]` — Trimmed query parameter `q` must be non-empty and at least 2 characters long (`!q || q.length < 2` returns empty suggestions immediately).
- `[route.ts:GET]` — Primary DuckDuckGo autocomplete request is bounded by a `2000ms` `AbortController` timeout (`setTimeout(() => controller.abort(), 2000)`).
- `[route.ts:GET]` — Upstream JSON payloads must satisfy `Array.isArray(data) && Array.isArray(data[1])`; DuckDuckGo results are sliced to at most 7 items (`.slice(0, 7)`) and Wikipedia opensearch fallback results are sliced to at most 6 items (`.slice(0, 6)`).
- `[route.ts:GET]` — Wikipedia opensearch fallback executes only inside the `catch` block when the DuckDuckGo request/parse throws; non-ok responses or malformed arrays fall through to empty suggestions.

## Side Effects
- `[route.ts:GET]` — Issues outbound HTTP `GET` request via `fetch` to `https://duckduckgo.com/ac/` with `User-Agent` and `Accept-Language` headers.
- `[route.ts:GET]` — Issues fallback outbound HTTP `GET` request via `fetch` to `https://${regionProfile.wikiLang}.wikipedia.org/w/api.php` (`action=opensearch`) if the primary `fetch` throws.
- `[route.ts:GET]` — Creates and clears a timer (`setTimeout`/`clearTimeout`) for request cancellation.

## Verification
- Run: `npm test`
