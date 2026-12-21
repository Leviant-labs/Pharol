# api/answer

## Overview
Next.js App Router API endpoint that synthesizes grounded answers and conversational follow-ups from search results, knowledge boxes, and instant answers, using Gemini with keyless-first Jina Reader page grounding (and Tier 2 `jinaApiKey` overflow) or a deterministic fallback synthesis.

## Interface
- `[route.ts:POST]` — Exported async `POST(req: NextRequest)` handler accepting JSON `{ query, results?, knowledgeBox?, instantAnswer?, followUpQuestion?, followUpHistory? }` and returning `NextResponse` JSON (`UnifiedAnswer`, `AnswerFollowUpTurn`, or `{ error: 'Missing query' }` with HTTP 400).

## Invariants
- `[route.ts:POST]` — Trimmed `query` must be non-empty; otherwise returns HTTP 400 `{ error: 'Missing query' }`.
- `[route.ts:POST]` — `topResults` is deduplicated by `r.url` and capped at 7 items, prioritizing unique domains (keyed by `${r.engine}-${r.journal || r.url}` for `doi.org`).
- `[route.ts:POST]` — `citations` are 1-indexed (`index: i + 1`) corresponding to `topResults`.
- `[route.ts:POST]` — `buildFallbackAnswer` caps `leadText` at 360 characters, `keyPoints` at 3 items, and `citations` at 5 items (`citations.slice(0, 5)`).
- `[route.ts:POST]` — Follow-up prompts include at most the last 4 turns of `followUpHistory` (`followUpHistory.slice(-4)`).
- `[route.ts:POST]` — Gemini-grounded `UnifiedAnswer` caps `keyPoints` at 3 items (`parsed.keyPoints.slice(0, 3)`).
- `[route.ts:POST]` — Top-level `catch` always returns HTTP 200 with a fallback `UnifiedAnswer` (`provider: 'instant-synthesis'`).

## Side Effects
- `[route.ts:POST]` — Reads `process.env.GEMINI_API_KEY` and resolves request/operator provider configuration via `resolveProviderConfig(requestProviderContext(req))`.
- `[route.ts:POST]` — When `!followUpQuestion` and `GEMINI_API_KEY` is present, enriches up to the first 2 non-Wikipedia URLs in `topResults` via `fetchJinaMarkdown(r.url, { tier: 'keyless', timeoutMs: 1400 })`, overflowing to `tier: 'keyed'` with `resolvedProviders.jinaApiKey` when the keyless call does not return `'ok'`.
- `[route.ts:POST]` — Calls the external Gemini API via `GoogleGenAI` (`ai.models.generateContent` with `model: 'gemini-4-hydrogen'` and `User-Agent: 'aistudio-build'`).

## Verification
- Run: `npm test`
