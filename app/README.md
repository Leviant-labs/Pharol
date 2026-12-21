# app

## Overview
Next.js App Router root directory defining the global HTML document shell, typography, metadata, client-side search application entry point, and child API/OpenSearch route namespaces.

## Interface
- `[layout.tsx:metadata]` — Exported Next.js `Metadata` object configuring `title`, `description`, `openGraph`, and `twitter` card metadata.
- `[layout.tsx:RootLayout]` — Default exported React component accepting `{ children: React.ReactNode }`, loading `Geist` (`--font-geist`) and `Geist_Mono` (`--font-geist-mono`) fonts, setting `<html lang="en" className="dark ...">` with `suppressHydrationWarning`, `<meta name="color-scheme" content="dark light" />`, and `<link rel="search" type="application/opensearchdescription+xml" title="Pharol" href="/opensearch.xml" />`.
- `[page.tsx:HomePage]` — Default exported `'use client'` React component managing search state, category routing (`all`, `images`, `videos`, `code`, `science`, `news`), SSE streaming (`/api/search/stream`) with `/api/search` fallback, `/api/news`, `/api/answer` synthesis and follow-up turns, `/api/providers` status, pagination, local history/bookmarks/settings, and rendering `OpticalVoidCanvas`, `OpticalTopMask`, `Navbar`, `LandingHero`, vertical result views, `PrivacyModal`, and footer.
- [api](./api/README.md) — Intermediate Blueprint grouping Pharol's backend API route handlers (`answer`, `capabilities`, `mcp`, `news`, `providers`, `reader`, `search`, `suggest`, `weather`).
- [opensearch.xml](./opensearch.xml/README.md) — OpenSearch 1.1 description XML route (`[route.ts:GET]`).

## Invariants
- `[page.tsx:fetchUnifiedAnswer]` — Returns early if `!searchData.query` or `searchData.results.length === 0`; uses monotonic `answerReqRef.current` so stale `/api/answer` responses do not overwrite newer state.
- `[page.tsx:executeSearch]` — Returns early if trimmed `searchQuery` is empty; aborts any prior `streamAbortRef` controller and checks monotonic `searchReqIdRef.current` before committing state.
- `[page.tsx:executeSearch]` — Early unified answer synthesis only fires for `'all'` or `'science'` categories when `batchResp.results.length >= 6`, `enginesUsed` includes one of `['wikipedia', 'duckduckgo', 'exa', 'parallel', 'openalex', 'semanticscholar']`, and `instantAnswer?.kind` is absent or `'encyclopedia'`.
- `[page.tsx:handleSelectCategory]` — Strips any `!bang` tokens from `activeQuery` via regex before re-searching so manual category tab switches are not overridden by bang syntax.
- `[page.tsx:handleLoadMore]` — Deduplicates appended results by normalized URL (`url.replace(/\/$/, '').toLowerCase()`) and sets `hasMore` to `Boolean(data.hasMore) && appended.length > 0`.
- `[page.tsx:handleGoHome]` — Resets `category` to `'all'`, aborts `streamAbortRef`, clears search/answer/pagination state, and removes `q` and `category` URL parameters.
- `[page.tsx:initializedRef]` — Ensures mount initialization effect executes at most once.

## Side Effects
- `[page.tsx:useEffect]` — Schedules `requestAnimationFrame` to load stored preferences/history/bookmarks, toggles `'dark'` class on `document.documentElement.classList`, calls `purgeLegacyProviderKeys()`, fetches `/api/providers` (`cache: 'no-store'`), reads `window.location.search`, and registers/cleans up `window` `'popstate'` listener.
- `[page.tsx:executeSearch]` — Mutates browser history via `window.history.pushState` (`q`, `category`), aborts prior `AbortController`, fetches `/api/news` or `/api/search/stream` (with `/api/search` fallback), and persists history via `saveLocalHistoryItem`.
- `[page.tsx:fetchUnifiedAnswer]` — Sends `POST` request to `/api/answer`.
- `[page.tsx:handleAskFollowUp]` — Sends `POST` request to `/api/answer` with `followUpQuestion` and `followUpHistory`.
- `[page.tsx:handleLoadMore]` — Fetches `/api/search` (`cache: 'no-store'`) for the next page.
- `[page.tsx:handleChangeRegion]` — Persists region via `setStoredRegion` and fetches `/api/news?topic=TOP` when in `'news'` category with no active query.
- `[page.tsx:handleSelectCategory]` — Fetches `/api/news?topic=TOP` when switching to `'news'` with no `activeQuery`.
- `[page.tsx:handleToggleTheme]` — Persists theme via `setStoredTheme`.
- `[page.tsx:handleChangeColorTheme]` — Persists color theme via `setStoredColorTheme`.
- `[page.tsx:handleToggleEngine]` — Persists active engines via `setStoredActiveEngines`.
- `[page.tsx:handleChangeTimeRange]` — Persists time range via `setStoredTimeRange`.
- `[page.tsx:handleBookmarkToggle]` — Mutates saved bookmarks via `toggleSaveBookmark`.
- `[page.tsx:renderSearchResults]` — Persists news access filter via `setStoredNewsAccessFilter`.
- `[page.tsx:HomePage]` — Mutates local history via `removeLocalHistoryItem` and `clearAllLocalHistory` from `LandingHero` callbacks.
- `[page.tsx:handleGoHome]` — Aborts `streamAbortRef` and mutates browser history via `window.history.pushState` (deletes `q` and `category`).

## Verification
- Run: `npm test`
