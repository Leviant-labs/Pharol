# api

## Overview
Intermediate Next.js App Router API namespace grouping Pharol's backend route handlers for metasearch, streaming search, news, grounded answer synthesis, webpage reading, query suggestions, weather, search profile configuration, provider credentials, server capabilities, and MCP JSON-RPC.

## Subdirectories & Boundaries
- `answer`: [./answer/README.md](./answer/README.md) — `POST` endpoint synthesizing grounded answers and conversational follow-ups via Gemini or deterministic fallback.
- `capabilities`: [./capabilities/README.md](./capabilities/README.md) — `GET` endpoint reporting manifest-derived active server environment keys, live keyless status, and MCP/OpenSearch discovery metadata.
- `config`: [./config/README.md](./config/README.md) — `GET`/`PUT`/`DELETE` local endpoint managing the persisted `~/.pharol/config.json` `SearchProfile` and redacted `liveCooldowns`.
- `mcp`: [./mcp/README.md](./mcp/README.md) — `GET`/`POST`/`OPTIONS` Model Context Protocol (MCP) JSON-RPC 2.0 server exposing search, news, reader, suggestion, weather, and paper tools.
- `news`: [./news/README.md](./news/README.md) — `GET` endpoint for news metasearch across topics, access tiers, regions, languages, and per-request policy overrides.
- `providers`: [./providers/README.md](./providers/README.md) — `GET`/`PATCH`/`DELETE` endpoint managing encrypted HTTP-only cookie storage and byte budget metrics for browser-scoped provider credentials.
- `reader`: [./reader/README.md](./reader/README.md) — `GET` endpoint extracting readable webpage content for a target URL.
- `search`: [./search/README.md](./search/README.md) — `GET` endpoint for synchronous metasearch results with policy overrides, plus SSE streaming in `./search/stream/README.md`.
- `suggest`: [./suggest/README.md](./suggest/README.md) — `GET` endpoint for query autocomplete suggestions via DuckDuckGo with Wikipedia OpenSearch fallback.
- `weather`: [./weather/README.md](./weather/README.md) — `GET` endpoint for coordinate/city geocoding and 5-day Open-Meteo weather forecasts.
