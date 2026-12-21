# Pharol Workspace Guidelines

## UI & Styling
- Follow the `optical-void-glass-ui` skill for all frontend work in `app/` and `components/`.
- Use `Geist` (`--font-geist`) and `Geist Mono` (`--font-geist-mono`) throughout—do not reintroduce serif fonts.
- Keep navigation and footer barless over Layer 0 (`OpticalVoidCanvas`) with `OpticalTopMask` occluding scrolled content behind the floating top nav; never put `mask-image` on the main scrolling wrapper (breaks `backdrop-filter`) or a non-auto `z-index` on the content wrapper (traps `fixed z-50` modals behind `z-30`/`z-40`).
- Use unified squircle radii (`squircle-xs`..`squircle-xl`, `corner-shape: squircle`) across all boxes, inputs, tabs, and buttons—avoid `rounded-full` ovals on controls.
- Keep glass borders whisper-faint and preserve clear, unblurred `.optical-aperture` wells inside `OpticalGlassPane`.
- Keep Layer 0 (`OpticalVoidCanvas` + `OpticalTopMask`) at `>= 80%` untouched `#040507` void with slender 4-hue mineral shafts (sapphire, amber, jade, coral); keep Homepage and `all` results at the neutral balanced composition (reset `category` to `'all'` in `handleGoHome`), and pass matching `category` and `active` props to both `OpticalVoidCanvas` and `OpticalTopMask` so vertical tab transitions (`images`, `videos`, `news`, `code`, `science`) pan/rotate into their dominant hue in lockstep.
- Keep search bars sleek (`py-2.5 sm:py-3` on `LandingHero`, `py-2` on vertical search views), label the top-right utility trigger **Settings** (`Settings` icon, not `Privacy`), and keep `UnifiedAnswerBox` at the top of the right-hand `<aside>` rail above Encyclopedia knowledge and Recent Coverage in `RegularSearchPage`.

## News Metasearch & Ranking
- Keep `duckduckgo-news` and `bing-news` in the same `bing-news-index` engine family in `lib/search-engine.ts` (`deduplicateAndRank`) so Bing-backed items do not get inflated multi-engine consensus over direct RSS journalism feeds.
- Do not chain multiple `-term` exclusion operators in Bing News RSS queries (`bing.com/news/search?format=rss` collapses to 0–1 items); use positive civic disambiguation in `buildUpstreamNewsQuery` plus post-fetch filtering via `classifySportsNewsItem` when `!isSportsQuery(...)`.
- Keep Portuguese direct feeds section-specific (`rtp.pt/noticias/rss/{pais,politica,economia,mundo}`, `noticiasaominuto.com/rss/{pais,economia,tech}`) and match RSS query terms on whole-word boundaries (`matchesWholeWord`) so place names like `porto` do not match `desporto` or `aeroporto`.
