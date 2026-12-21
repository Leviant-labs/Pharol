# api/providers

## Overview
Next.js App Router API endpoint for inspecting, updating, and clearing encrypted browser-scoped provider API credentials stored in an HTTP-only cookie, alongside cookie payload budget telemetry.

## Interface
- `[route.ts:dynamic]` — Exported Next.js route segment config set to `'force-dynamic'`.
- `[route.ts:GET]` — Exported async `GET(req: NextRequest)` handler returning `{ configured, storageAvailable, expiresInHours: 8, usedBytes, maxBytes: 2500 }` or a `403` error JSON.
- `[route.ts:PATCH]` — Exported async `PATCH(req: NextRequest)` handler returning `{ configured, usedBytes, maxBytes: 2500 }` or a `400`/`403`/`413`/`415`/`503` error JSON.
- `[route.ts:DELETE]` — Exported async `DELETE(req: NextRequest)` handler returning `{ configured: providerStatus({}), usedBytes: 0, maxBytes: 2500 }` or a `403` error JSON.

## Invariants
- `[route.ts:GET]` — Enforces `sameOrigin(req)`, returning `403` if false.
- `[route.ts:PATCH]` — Enforces `sameOrigin(req, true)`, returning `403` if false.
- `[route.ts:PATCH]` — Enforces `origin.protocol === 'https:'` or `origin.hostname` in `['localhost', '127.0.0.1', '[::1]']` on `new URL(providerOrigin(req))`, returning `400` otherwise.
- `[route.ts:PATCH]` — Requires truthy `credentialKey()`, returning `503` otherwise.
- `[route.ts:PATCH]` — Requires request `'content-type'` header starting with `'application/json'`, returning `415` otherwise.
- `[route.ts:PATCH]` — Enforces request body size `<= 8192` bytes (returning `413` if exceeded) and valid JSON parsing (returning `400` if invalid).
- `[route.ts:DELETE]` — Enforces `sameOrigin(req, true)`, returning `403` if false.
- `[route.ts:headers]` — Responses include `'Cache-Control': 'private, no-store'` and `Vary: 'Cookie'`.
- `[route.ts:cookieOptions]` — Cookie attributes set `httpOnly: true`, `secure: process.env.NODE_ENV === 'production'`, `sameSite: 'strict'`, `path: '/'`, and `maxAge: CREDENTIAL_TTL_SECONDS`.

## Side Effects
- `[route.ts:PATCH]` — Calls `reader.cancel()` on `req.body` stream when byte size exceeds `8192`.
- `[route.ts:PATCH]` — Sets `PROVIDER_COOKIE` on response via `response.cookies.set(PROVIDER_COOKIE, sealProviders(config), cookieOptions)`.
- `[route.ts:DELETE]` — Clears `PROVIDER_COOKIE` on response via `response.cookies.set(PROVIDER_COOKIE, '', { ...cookieOptions, maxAge: 0 })`.

## Verification
- Run: `npm test`
