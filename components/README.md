# Components

## Overview
Client-side React UI components for the Pharol metasearch application, implementing the Optical Void Glass design system (`OpticalVoidCanvas`, `OpticalTopMask`, `OpticalGlassPane`, `OpticalAperture`), navigation (`Navbar`), landing experience (`LandingHero` with `WeatherWidget`, `NewsWidget`, and `LocalHistoryWidget`), vertical search views (`RegularSearchPage`, `ImagesPageView`, `VideosPageView`, `NewsPageView`, `CodePageView`, `AcademiaPageView`), AI synthesis (`UnifiedAnswerBox`), advanced query controls (`AdvancedSearchPanel`), and modal workflows (`ReaderModeModal`, `PrivacyModal` with modular tabs under `components/settings/`).

## Interface
- `[OpticalVoidCanvas.tsx:OpticalVoidCanvas]` / `[OpticalTopMask]` — Fixed Layer 0 canvas (`>= 80%` `#040507` void) and floating top-nav occluder kept in category/active lockstep.
- `[OpticalGlassPane.tsx:OpticalGlassPane]` / `[OpticalAperture]` — Frosted glass container punching crisp unblurred squircle apertures over SVG-masked wells.
- `[Navbar.tsx:Navbar]` — Barless category navigation tabs (`all`, `images`, `videos`, `news`, `code`, `science`), region selector, theme toggle, home trigger, and **Settings** trigger.
- `[LandingHero.tsx:LandingHero]` — Hero search bar, autocomplete suggestions, `!bang` shortcuts, Local Briefing widgets (`WeatherWidget`, `NewsWidget`, `LocalHistoryWidget`), and `ReaderModeModal`.
- `[RegularSearchPage.tsx:RegularSearchPage]` — Primary web search view with manifest-driven `AdvancedSearchPanel`, instant utilities, `intentSections`, right-rail `UnifiedAnswerBox` / knowledge box / Recent Coverage, and `ReaderModeModal`.
- `[ImagesPageView.tsx]` / `[VideosPageView.tsx]` / `[NewsPageView.tsx]` / `[CodePageView.tsx]` / `[AcademiaPageView.tsx]` — Category search views wired with active region/provider context (`NewsPageView` badge & subtitle, `CodePageView` `grep-app`/`parallel`/`exa`/`keenable` hints, `AcademiaPageView` `exa`/`keenable`/`parallel`/`jina-search`).
- `[AdvancedSearchPanel.tsx:AdvancedSearchPanel]` — Manifest-derived engine groups for ephemeral per-query engine toggles, plus **Reset to profile** and **Save as default** persistence via `/api/config`.
- `[ReaderModeModal.tsx:ReaderModeModal]` — Modal article/paper/video reader showing extraction source (`tavily`, `parallel`, `exa`, `you`, `jina-reader`, `firecrawl`, `keenable`, etc.).
- `[PrivacyModal.tsx:PrivacyModal]` — Native top-layer `<dialog>` (`showModal()`, `closedby="any"`) wrapping `6` settings tabs in `OpticalGlassPane` (`max-w-3xl`):
  - `settings` (Privacy & Data), `mcp` (MCP & Browser Search) inline in `PrivacyModal.tsx`
  - `keys` -> `[settings/KeysQuotasTab.tsx]` (manifest-derived keys, `usedBytes / 2,500 B` cookie budget meter, live keyless status)
  - `engines` -> `[settings/EnginesFallbackTab.tsx]` (category active engines, `PROFILE_PRESETS`, `tier1Chain` ordering, AI slots & execution strategy)
  - `ranking` -> `[settings/RankingFusionTab.tsx]` (`fusion.method`, `rrfK`, per-engine weights, family deduplication)
  - `region` -> `[settings/RegionFeedsTab.tsx]` (regional news defaults, Google News decode mode, custom RSS feeds, OPML import/export)

## Invariants
- `[PrivacyModal.tsx:PrivacyModal]` — Renders inside native `<dialog>` with `overscroll-behavior: contain` top-layer locking (`app/globals.css`), `role="tablist"` / `tab` / `tabpanel` ARIA semantics, and persists profile changes atomically through `GET`/`PUT`/`DELETE /api/config`.
- `[AdvancedSearchPanel.tsx:AdvancedSearchPanel]` — Derives grouped engines from `PROVIDER_MANIFEST`; toggling engines updates only per-query ephemeral overrides (`?engines=`) rather than mutating legacy browser storage.
- `[OpticalVoidCanvas.tsx]` — `handleGoHome` resets category to `'all'` and passes matching `category`/`active` props to both `OpticalVoidCanvas` and `OpticalTopMask`.

## Verification
- Run: `npm test && npm run build && npm run lint`
