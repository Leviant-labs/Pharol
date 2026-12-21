# opensearch.xml

## Overview
Next.js App Router route handler that serves the OpenSearch 1.1 description XML document, enabling browsers to register Pharol as a search engine with HTML search and JSON autocomplete endpoints.

## Interface
- `[route.ts:GET]` — Exported async `GET(req: NextRequest)` handler returning a `NextResponse` (HTTP 200) containing OpenSearch 1.1 XML defining `text/html` (`${origin}/?q={searchTerms}`) and `application/x-suggestions+json` (`${origin}/api/suggest?q={searchTerms}&amp;format=opensearch`) URLs.

## Invariants
- `[route.ts:GET]` — Protocol `proto` resolves in order: `x-forwarded-proto` header, `req.nextUrl.protocol.replace(':', '')`, `'http'`.
- `[route.ts:GET]` — Host `host` resolves in order: `x-forwarded-host` header, `host` header, `'localhost:3000'`.
- `[route.ts:GET]` — Response always sets status `200`, `Content-Type: application/opensearchdescription+xml; charset=utf-8`, and `Cache-Control: public, max-age=3600`.

## Side Effects
- None

## Verification
- Run: `npm test`
