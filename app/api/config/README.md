# `/api/config`

Local search profile management endpoint backed by `~/.pharol/config.json` (or `PHAROL_CONFIG_PATH`).

## Security & Caching Guards
- **Same-origin + loopback enforcement**: All methods validate `sameOrigin(req, requireOrigin, { requireLoopbackFallback: true })`. When `PHAROL_ORIGIN` is unset, non-loopback `Host` headers are rejected with `403`. Mutating methods (`PUT`, `DELETE`) require an explicit matching `Origin` header (`403` otherwise).
- **Caching**: Every response includes `Cache-Control: private, no-store` and `Vary: Cookie, Origin`.
- **Payload limits & SSRF protection**: `PUT` requires `Content-Type: application/json` (`415`), rejects bodies larger than `64 KB` (`413`), and validates all profile fields and `news.customFeeds` entries (`http:`/`https:` only, private/loopback hosts blocked, max `25` feeds) before atomic write (`400` on validation errors).

## Endpoints

### `GET /api/config`
Returns:
- `profile`: Active persisted `SearchProfile`.
- `defaults`: Canonical `DEFAULT_SEARCH_PROFILE`.
- `displayPath`: Human-readable config location (`~/.pharol/config.json`).
- `liveCooldowns`: Redacted cooldown ledger snapshot (`snapshotRedactedCooldowns()`, omitting keyed hash material).

### `PUT /api/config`
Accepts either a raw `SearchProfile` JSON object or `{ "profile": ... }`, validates strictly via `saveSearchProfile`, writes atomically, and returns `{ "profile": saved }`.

### `DELETE /api/config`
Resets the persisted profile to `DEFAULT_SEARCH_PROFILE` and returns `{ "profile": DEFAULT_SEARCH_PROFILE }`.
