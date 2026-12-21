# api/news

## Overview
Next.js App Router API endpoint for news metasearch, forwarding query, topic, access, region, language, and per-request policy override parameters to the keyless-first news search engine.

## Interface
- `[route.ts:GET]` — Exported async `GET(req: NextRequest)` handler validating policy overrides (`fusion`, `strategy`, `tier1`, `noAi`, `profile`) via `parsePolicyOverridesFromParams(params)` (HTTP `400` on invalid values) and returning `NextResponse.json(data)` with `Cache-Control: private, no-store`.

## Invariants
- `[route.ts:GET]` — Fails closed with HTTP `400` on invalid `fusion`, `strategy`, `tier1`, `noAi`, or `profile` query parameters.
- `[route.ts:GET]` — `access` defaults to `'all'` when `params.get('access')` is falsy; `region` defaults to `'auto'` when omitted (`searchNews` applies explicit non-`'auto'` `?region=` over `profile.news.region`).
- `[route.ts:GET]` — Passive browsing (empty `q`) fires zero AI calls unless `profile.news.runOnEmptyQuery` is enabled; active `q` searches execute the configured keyless-first AI pool (`tinyfish` primary).
- `[route.ts:GET]` — Response header `'Cache-Control'` is always set to `'private, no-store'`.

## Side Effects
- `[route.ts:GET]` — Invokes `searchNews(...)` with `policyOverrides` and `requestProviderContext(req)` per `GET` request.

## Verification
- Run: `npm test`
