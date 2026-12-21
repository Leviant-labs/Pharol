# api/mcp

## Overview
Next.js App Router API endpoint implementing a Model Context Protocol (MCP) JSON-RPC 2.0 server over HTTP, exposing Pharol's search, news, reader, suggestion, weather, and academic paper tools with per-call policy overrides backed by `loadSearchProfile`.

## Interface
- `[route.ts:OPTIONS]` — Exported async `OPTIONS` handler returning HTTP 204 with `CORS_HEADERS`.
- `[route.ts:GET]` — Exported async `GET(req: NextRequest)` handler returning MCP server metadata (`name`, `version`, `protocol`, `endpoint`, and mapped `SEARX_MCP_TOOLS`).
- `[route.ts:POST]` — Exported async `POST(req: NextRequest)` JSON-RPC 2.0 handler supporting `'initialize'` (`protocolVersion: '2025-03-26'`), `'notifications/initialized'`, `'ping'`, `'tools/list'`, and `'tools/call'` for `PAPER_TOOL_NAMES`, `'web_search'`, `'academic_search'`, `'news_search'`, `'read_webpage'`, `'suggest_queries'`, and `'get_weather'`.
- `web_search`, `news_search`, and `academic_search` accept optional policy arguments `fusion`, `strategy`, `engines`, and `noAi`.

## Invariants
- `[route.ts:CORS_HEADERS]` — All responses set `Cache-Control: private, no-store`, `Vary: Cookie, Origin`, `Access-Control-Allow-Origin: *`, `Access-Control-Allow-Methods: GET, POST, OPTIONS`, and `Access-Control-Allow-Headers: Content-Type, Authorization, Mcp-Session-Id, MCP-Protocol-Version`.
- `[route.ts:POST]` — Invalid JSON returns HTTP 400 with JSON-RPC error `-32700`; missing/non-string `method` returns HTTP 400 with `-32600`; empty required fields (`query` or `url`) or invalid `fusion`/`strategy`/`engines`/`noAi` arguments validated via `parsePolicyOverridesFromArgs` return HTTP 400 with JSON-RPC `-32602`; unknown tool or method returns HTTP 404 with `-32601`; uncaught tool errors return HTTP 500 with `-32000`.
- `[route.ts:POST]` — `'web_search'` and `'academic_search'` load profile configuration via `loadSearchProfile` inside metasearch and cap returned items via `slice(0, 15)`; `'academic_search'` forces `category: 'science'` and `ignoreBangRouting: true`; `'news_search'` defaults `access` to `'free'`; `'get_weather'` defaults `city` to `'London'`.

## Side Effects
- `[route.ts:POST]` — Executes tool calls via `runPaperTool`, `runMetasearch`, `searchNews`, `readWebpage`, `suggestGET` (with a synthetic `NextRequest` to `http://localhost:3000/api/suggest`), and `weatherGET` (with a synthetic `NextRequest` to `http://localhost:3000/api/weather`), reading request provider context via `requestProviderContext(req)`.

## Verification
- Run: `npm test`
