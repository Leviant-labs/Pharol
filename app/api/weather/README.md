# api/weather

## Overview
Next.js App Router API endpoint that resolves geographic coordinates (via explicit coordinates, Nominatim reverse geocoding, or Open-Meteo geocoding) and returns current conditions plus a 5-day forecast from Open-Meteo.

## Interface
- `[route.ts:GET]` — Exported async `GET(req: NextRequest)` route handler reading query params `city`, `lat`, and `lon`, and returning `NextResponse.json` typed as `WeatherData`.

## Invariants
- `[route.ts:GET]` — `hasExplicitCoords` is true only when both `lat` and `lon` parse as non-`NaN` floats (`!isNaN(lat) && !isNaN(lon)`).
- `[route.ts:GET]` — If `isNaN(lat) || isNaN(lon)` after optional geocoding, coordinates and location fall back to London (`lat = 51.5074`, `lon = -0.1278`, `resolvedCity = 'London'`, `resolvedCountry = 'GB'`).
- `[route.ts:GET]` — `dailyList` includes at most 5 entries (`Math.min(dates.length, 5)`), and numeric weather metrics (`temperature`, `apparentTemperature`, `humidity`, `windSpeed`, `tempMax`, `tempMin`) are rounded with `Math.round` defaulting missing values to `0`.
- `[route.ts:GET]` — Any thrown error in the `try` block (including `!weatherRes.ok`) is caught and returns an HTTP 200 `NextResponse.json(fallback)` `WeatherData` payload.

## Side Effects
- `[route.ts:GET]` — Outbound `fetch` to `https://nominatim.openstreetmap.org/reverse` with header `User-Agent: SearXMinimal/1.0` when `hasExplicitCoords && !rawCityParam`.
- `[route.ts:GET]` — Outbound `fetch` to `https://geocoding-api.open-meteo.com/v1/search` with `{ next: { revalidate: 3600 } }` when `!hasExplicitCoords`.
- `[route.ts:GET]` — Outbound `fetch` to `https://api.open-meteo.com/v1/forecast` with `{ next: { revalidate: 1800 } }`.

## Verification
- Run: `npm test`
