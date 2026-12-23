'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Navbar } from '@/components/Navbar';
import { SilkBackdrop, SilkOccluder } from '@/components/SilkBackdrop';
import { LandingHero } from '@/components/LandingHero';
import { RegularSearchPage } from '@/components/RegularSearchPage';
import { NewsPageView } from '@/components/NewsPageView';
import { ImagesPageView } from '@/components/ImagesPageView';
import { VideosPageView } from '@/components/VideosPageView';
import { CodePageView } from '@/components/CodePageView';
import { AcademiaPageView } from '@/components/AcademiaPageView';
import { PrivacyModal, type ModalTab } from '@/components/PrivacyModal';
import { parseSearchSyntax } from '@/lib/search-engine';
import { DEFAULT_SEARCH_PROFILE } from '@/lib/search/profile-schema';
import {
  SearchCategory,
  SearchProfile,
  SearchResponse,
  SearchResult,
  LocalHistoryItem,
  SavedBookmark,
  ColorTheme,
  CustomPalette,
  UnifiedAnswer,
  AnswerFollowUpTurn,
  TimeRange,
  NewsAccessFilter,
  SearchRegion,
  ProviderKeyStatus,
} from '@/lib/search-types';
import {
  getLocalHistory,
  saveLocalHistoryItem,
  removeLocalHistoryItem,
  clearAllLocalHistory,
  getSavedBookmarks,
  toggleSaveBookmark,
  isUrlBookmarked,
  getStoredColorTheme,
  setStoredColorTheme,
  getStoredCustomPalette,
  setStoredCustomPalette,
  getStoredTimeRange,
  setStoredTimeRange,
  getStoredNewsAccessFilter,
  setStoredNewsAccessFilter,
  getStoredRegion,
  setStoredRegion,
  purgeLegacyEngineStorage,
  purgeLegacyProviderKeys,
} from '@/lib/local-storage';

function buildEnginesQueryParam(cat: SearchCategory, override: string[] | null): string {
  return override !== null && (cat === 'all' || cat === 'code' || cat === 'science')
    ? `&engines=${encodeURIComponent(override.join(','))}`
    : '';
}

export default function HomePage() {
  const [query, setQuery] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [category, setCategory] = useState<SearchCategory>('all');
  const [isSearching, setIsSearching] = useState(false);
  const [loading, setLoading] = useState(false);
  const [searchResponse, setSearchResponse] = useState<SearchResponse | null>(null);
  const [newsResults, setNewsResults] = useState<SearchResult[]>([]);

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  // Unified AI Answer state
  const [unifiedAnswer, setUnifiedAnswer] = useState<UnifiedAnswer | null>(null);
  const [answerLoading, setAnswerLoading] = useState(false);
  const [followUpTurns, setFollowUpTurns] = useState<AnswerFollowUpTurn[]>([]);
  const [followUpLoading, setFollowUpLoading] = useState(false);
  const answerReqRef = useRef(0);
  const streamAbortRef = useRef<AbortController | null>(null);
  const searchReqIdRef = useRef(0);
  const initializedRef = useRef(false);

  // Search profile (persisted in ~/.pharol/config.json via /api/config) + ephemeral per-query engine overrides
  const [isAdvancedOpen, setIsAdvancedOpen] = useState(false);
  const [searchProfile, setSearchProfile] = useState<SearchProfile>(DEFAULT_SEARCH_PROFILE);
  const [ephemeralEngines, setEphemeralEngines] = useState<string[] | null>(null);
  const [timeRange, setTimeRange] = useState<TimeRange>('all');
  const [region, setRegion] = useState<SearchRegion>('auto');
  const [activeNewsRegion, setActiveNewsRegion] = useState<SearchRegion | undefined>(undefined);
  const [newsAccessFilter, setNewsAccessFilter] = useState<NewsAccessFilter>('free');

  // Theme & Appearance
  const [colorTheme, setColorTheme] = useState<ColorTheme>('slate');
  const [customPalettes, setCustomPalettes] = useState<Partial<Record<ColorTheme, CustomPalette>>>({});

  // Privacy & Local Storage state
  const [history, setHistory] = useState<LocalHistoryItem[]>([]);
  const [bookmarks, setBookmarks] = useState<SavedBookmark[]>([]);
  const [providerKeyStatus, setProviderKeyStatus] = useState<ProviderKeyStatus>({});
  const [providerCookieBytes, setProviderCookieBytes] = useState<{ usedBytes: number; maxBytes: number }>({
    usedBytes: 0,
    maxBytes: 2500,
  });
  const [isPrivacyModalOpen, setIsPrivacyModalOpen] = useState(false);
  const [modalInitialTab, setModalInitialTab] = useState<ModalTab>('privacy');

  const currentDefaultEngines = searchProfile.categories[category].activeEngines;

  const applyPaletteVars = (theme: ColorTheme, override?: CustomPalette | null) => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.dataset.palette = theme;
    const keys = [
      '--accent-primary', '--accent-primary-rgb',
      '--accent-warm', '--accent-warm-rgb',
      '--accent-signal', '--accent-signal-rgb',
      '--accent-alert', '--accent-alert-rgb',
    ];
    if (!override) {
      keys.forEach((k) => root.style.removeProperty(k));
      return;
    }
    const hexToRgb = (h: string) => {
      const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(h);
      return m ? `${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}` : '56, 189, 248';
    };
    root.style.setProperty('--accent-primary', override.planeA);
    root.style.setProperty('--accent-primary-rgb', hexToRgb(override.planeA));
    root.style.setProperty('--accent-warm', override.planeB);
    root.style.setProperty('--accent-warm-rgb', hexToRgb(override.planeB));
    root.style.setProperty('--accent-signal', override.poolC);
    root.style.setProperty('--accent-signal-rgb', hexToRgb(override.poolC));
    root.style.setProperty('--accent-alert', override.poolD);
    root.style.setProperty('--accent-alert-rgb', hexToRgb(override.poolD));
  };

  const handleChangeColorTheme = (newColor: ColorTheme) => {
    setColorTheme(newColor);
    setStoredColorTheme(newColor);
    applyPaletteVars(newColor, customPalettes[newColor]);
  };

  const handleUpdateCustomPalette = (theme: ColorTheme, next: CustomPalette | null) => {
    setCustomPalettes((prev) => {
      const updated = { ...prev };
      if (next) updated[theme] = next;
      else delete updated[theme];
      setStoredCustomPalette(updated);
      return updated;
    });
    if (theme === colorTheme) {
      applyPaletteVars(theme, next);
    }
  };

  const handleToggleEphemeralEngine = (eng: string) => {
    setEphemeralEngines((prev) => {
      const base = prev ?? currentDefaultEngines;
      return base.includes(eng) ? base.filter((e) => e !== eng) : [...base, eng];
    });
  };

  const handleProviderKeysUpdated = useCallback(
    (next: ProviderKeyStatus, meta?: { usedBytes: number; maxBytes: number }) => {
      setProviderKeyStatus(next);
      if (meta) setProviderCookieBytes(meta);
    },
    []
  );

  const fetchUnifiedAnswer = useCallback(
    async (searchData: SearchResponse, preserveExisting = false) => {
      if (!searchData.query || searchData.results.length === 0) return;
      const reqId = ++answerReqRef.current;
      if (!preserveExisting) {
        setAnswerLoading(true);
        setUnifiedAnswer(null);
      }

      try {
        const res = await fetch('/api/answer', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            query: searchData.query,
            results: searchData.results.slice(0, 8),
            knowledgeBox: searchData.knowledgeBox,
            instantAnswer: searchData.instantAnswer,
          }),
        });
        if (res.ok && reqId === answerReqRef.current) {
          const ans: UnifiedAnswer = await res.json();
          setUnifiedAnswer(ans);
        }
      } catch {
        // ignore
      } finally {
        if (reqId === answerReqRef.current) {
          setAnswerLoading(false);
        }
      }
    },
    []
  );

  const executeSearch = useCallback(
    async (
      searchQuery: string,
      searchCategory?: SearchCategory,
      overrideTimeRange?: TimeRange,
      overrideEngines?: string[] | null,
      overrideRegion?: SearchRegion
    ) => {
      const trimmed = searchQuery.trim();
      if (!trimmed) return;

      // Cancel any previous streaming request
      if (streamAbortRef.current) {
        streamAbortRef.current.abort();
      }
      const controller = new AbortController();
      streamAbortRef.current = controller;
      const reqId = ++searchReqIdRef.current;

      const parsed = parseSearchSyntax(trimmed);
      const effectiveCategory: SearchCategory = parsed.bang
        ? parsed.bang.category
        : searchCategory ?? category;
      const effectiveTimeRange = overrideTimeRange ?? timeRange;
      const effectiveEngines = overrideEngines !== undefined ? overrideEngines : ephemeralEngines;
      const effectiveRegion = overrideRegion ?? region;
      const browserLang = typeof navigator !== 'undefined' ? navigator.language || '' : '';
      const regionParams = `&region=${encodeURIComponent(effectiveRegion)}&lang=${encodeURIComponent(browserLang)}`;

      setLoading(true);
      setIsSearching(true);
      setActiveQuery(trimmed);
      setCategory(effectiveCategory);
      setUnifiedAnswer(null);
      setAnswerLoading(false);
      setFollowUpTurns([]);
      setFollowUpLoading(false);
      setCurrentPage(1);
      setHasMore(false);
      setLoadingMore(false);
      let earlyAnswerTriggered = false;
      let earlyAnswerTopKey = '';

      const url = new URL(window.location.href);
      url.searchParams.set('q', trimmed);
      url.searchParams.set('category', effectiveCategory);
      window.history.pushState({}, '', url.toString());

      try {
        if (effectiveCategory === 'news') {
          const newsParams = new URLSearchParams();
          const hasNewsInline = Boolean(
            parsed.bang ||
              parsed.timeRange ||
              parsed.regionOverride ||
              parsed.newsAccess ||
              parsed.newsTopic
          );
          if (parsed.cleanQuery || !hasNewsInline) {
            newsParams.set('q', parsed.cleanQuery || trimmed);
          }
          newsParams.set('topic', parsed.newsTopic || 'TOP');
          if (parsed.newsAccess) {
            newsParams.set('access', parsed.newsAccess);
          }
          const newsRegion = parsed.regionOverride || effectiveRegion;
          newsParams.set('region', newsRegion);
          const newsTimeRange = parsed.timeRange || effectiveTimeRange;
          if (newsTimeRange && newsTimeRange !== 'all') {
            newsParams.set('timeRange', newsTimeRange);
          }
          newsParams.set('lang', browserLang);
          const endpoint = `/api/news?${newsParams.toString()}`;
          const res = await fetch(endpoint, { signal: controller.signal });
          if (res.ok && reqId === searchReqIdRef.current) {
            const data = await res.json();
            const items: SearchResult[] = data.items || [];
            setNewsResults(items);
            setActiveNewsRegion(data.region || undefined);
            saveLocalHistoryItem(trimmed, 'news', items.length);
            setHistory(getLocalHistory());
          }
          if (reqId === searchReqIdRef.current) {
            setLoading(false);
          }
          return;
        }

        const enginesQuery = buildEnginesQueryParam(effectiveCategory, effectiveEngines);

        const streamUrl = `/api/search/stream?q=${encodeURIComponent(
          trimmed
        )}&category=${effectiveCategory}&page=1&timeRange=${effectiveTimeRange}${enginesQuery}${regionParams}`;

        const res = await fetch(streamUrl, {
          signal: controller.signal,
        });
        if (!res.ok || !res.body) {
          throw new Error('Streaming unavailable');
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let finalPayload: SearchResponse | null = null;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (reqId !== searchReqIdRef.current) break;

          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() || '';

          for (const frame of frames) {
            const lines = frame.split('\n');
            let eventName = 'message';
            let dataLine = '';
            for (const line of lines) {
              if (line.startsWith('event:')) {
                eventName = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataLine += line.slice(5).trim();
              }
            }
            if (!dataLine) continue;

            try {
              const parsedData = JSON.parse(dataLine);
              if (eventName === 'batch' && reqId === searchReqIdRef.current) {
                const batchResp = parsedData as SearchResponse;
                setSearchResponse(batchResp);
                if (batchResp.results.length > 0 || batchResp.instantAnswer) {
                  setLoading(false);
                }
                if (
                  !earlyAnswerTriggered &&
                  (effectiveCategory === 'all' || effectiveCategory === 'science') &&
                  batchResp.results.length >= 6 &&
                  batchResp.enginesUsed.some((e) =>
                    [
                      'wikipedia',
                      'duckduckgo',
                      'keenable',
                      'tavily',
                      'you',
                      'exa',
                      'parallel',
                      'openalex',
                      'semanticscholar',
                    ].includes(e)
                  ) &&
                  !(
                    batchResp.instantAnswer?.kind &&
                    batchResp.instantAnswer.kind !== 'encyclopedia'
                  )
                ) {
                  earlyAnswerTriggered = true;
                  earlyAnswerTopKey = batchResp.results
                    .slice(0, 3)
                    .map((r) => r.url)
                    .join('|');
                  fetchUnifiedAnswer(batchResp, false);
                }
              } else if (eventName === 'done' && reqId === searchReqIdRef.current) {
                finalPayload = parsedData as SearchResponse;
                setSearchResponse(finalPayload);
                setCurrentPage(finalPayload.page || 1);
                setHasMore(Boolean(finalPayload.hasMore));
                setLoading(false);
              }
            } catch {
              // ignore malformed SSE chunk
            }
          }
        }

        if (reqId === searchReqIdRef.current) {
          setLoading(false);
          if (finalPayload) {
            saveLocalHistoryItem(trimmed, effectiveCategory, finalPayload.totalResults);
            setHistory(getLocalHistory());
            if (
              (effectiveCategory === 'all' || effectiveCategory === 'science') &&
              finalPayload.results.length > 0 &&
              !(
                finalPayload.instantAnswer?.kind &&
                finalPayload.instantAnswer.kind !== 'encyclopedia'
              )
            ) {
              const finalTopKey = finalPayload.results
                .slice(0, 3)
                .map((r) => r.url)
                .join('|');
              if (!earlyAnswerTriggered) {
                fetchUnifiedAnswer(finalPayload, false);
              } else if (finalTopKey !== earlyAnswerTopKey) {
                fetchUnifiedAnswer(finalPayload, true);
              }
            }
          }
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        // Fallback to standard JSON search endpoint if streaming fails
        if (reqId === searchReqIdRef.current && effectiveCategory !== 'news') {
          try {
            const enginesQuery = buildEnginesQueryParam(effectiveCategory, effectiveEngines);
            const browserLangFallback =
              typeof navigator !== 'undefined' ? navigator.language || '' : '';
            const fallbackRes = await fetch(
              `/api/search?q=${encodeURIComponent(
                trimmed
              )}&category=${effectiveCategory}&page=1&timeRange=${effectiveTimeRange}${enginesQuery}&region=${encodeURIComponent(effectiveRegion)}&lang=${encodeURIComponent(browserLangFallback)}`,
              { signal: controller.signal }
            );
            if (fallbackRes.ok && reqId === searchReqIdRef.current) {
              const data: SearchResponse = await fallbackRes.json();
              setSearchResponse(data);
              setCurrentPage(data.page || 1);
              setHasMore(Boolean(data.hasMore));
              saveLocalHistoryItem(trimmed, effectiveCategory, data.totalResults);
              setHistory(getLocalHistory());
              if (
                (effectiveCategory === 'all' || effectiveCategory === 'science') &&
                data.results.length > 0
              ) {
                fetchUnifiedAnswer(data);
              }
            }
          } catch {
            // ignore
          } finally {
            if (reqId === searchReqIdRef.current) {
              setLoading(false);
            }
          }
        } else if (reqId === searchReqIdRef.current) {
          setLoading(false);
        }
      }
    },
    [category, timeRange, ephemeralEngines, region, fetchUnifiedAnswer]
  );

  const handleLoadMore = useCallback(async () => {
    if (!activeQuery || loadingMore || !hasMore) return;
    const nextPage = currentPage + 1;
    setLoadingMore(true);

    try {
      const enginesQuery = buildEnginesQueryParam(category, ephemeralEngines);
      const browserLang = typeof navigator !== 'undefined' ? navigator.language || '' : '';
      const res = await fetch(
        `/api/search?q=${encodeURIComponent(
          activeQuery
        )}&category=${category}&page=${nextPage}&timeRange=${timeRange}${enginesQuery}&region=${encodeURIComponent(region)}&lang=${encodeURIComponent(browserLang)}`,
        { cache: 'no-store' }
      );
      if (res.ok) {
        const data: SearchResponse = await res.json();
        setSearchResponse((prev) => {
          if (!prev) return data;
          const seen = new Set(
            prev.results.map((r) => r.url.replace(/\/$/, '').toLowerCase())
          );
          const appended = data.results.filter(
            (r) => !seen.has(r.url.replace(/\/$/, '').toLowerCase())
          );
          const mergedResults = [...prev.results, ...appended];
          const mergedEngines = Array.from(
            new Set([...prev.enginesUsed, ...data.enginesUsed])
          );
          return {
            ...prev,
            results: mergedResults,
            totalResults: mergedResults.length,
            enginesUsed: mergedEngines,
            page: nextPage,
            hasMore: Boolean(data.hasMore) && appended.length > 0,
            engineHealth: data.engineHealth || prev.engineHealth,
          };
        });
        setCurrentPage(nextPage);
        setHasMore(Boolean(data.hasMore) && data.results.length > 0);
      }
    } catch {
      // ignore
    } finally {
      setLoadingMore(false);
    }
  }, [activeQuery, category, currentPage, hasMore, loadingMore, ephemeralEngines, timeRange, region]);

  const handleChangeTimeRange = (newRange: TimeRange) => {
    setTimeRange(newRange);
    setStoredTimeRange(newRange);
    const targetQ = query.trim() || activeQuery;
    if (isSearching && targetQ && category !== 'news') {
      executeSearch(targetQ, category, newRange, ephemeralEngines, region);
    }
  };

  const handleResetEphemeralEngines = () => {
    setEphemeralEngines(null);
    const targetQ = query.trim() || activeQuery;
    if (isSearching && targetQ && category !== 'news') {
      executeSearch(targetQ, category, timeRange, null, region);
    }
  };

  const handleSaveEnginesAsDefault = async (enginesToSave: string[]) => {
    const updatedProfile: SearchProfile = {
      ...searchProfile,
      categories: {
        ...searchProfile.categories,
        [category]: {
          ...searchProfile.categories[category],
          activeEngines: enginesToSave,
        },
      },
    };
    const res = await fetch('/api/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile: updatedProfile }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.profile) {
        setSearchProfile(data.profile);
      }
      setEphemeralEngines(null);
    }
  };

  const handleChangeRegion = (newRegion: SearchRegion) => {
    setRegion(newRegion);
    setStoredRegion(newRegion);
    const targetQ = query.trim() || activeQuery;
    if (isSearching) {
      if (category === 'news' && !targetQ) {
        const browserLang = typeof navigator !== 'undefined' ? navigator.language || '' : '';
        setLoading(true);
        fetch(`/api/news?topic=TOP&region=${encodeURIComponent(newRegion)}&lang=${encodeURIComponent(browserLang)}`)
          .then((res) => res.json())
          .then((data) => {
            setNewsResults(data.items || []);
            setActiveNewsRegion(data.region || undefined);
          })
          .finally(() => setLoading(false));
      } else if (targetQ) {
        executeSearch(targetQ, category, timeRange, ephemeralEngines, newRegion);
      }
    }
  };

  const executeSearchRef = useRef(executeSearch);
  useEffect(() => {
    executeSearchRef.current = executeSearch;
  }, [executeSearch]);

  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;

    const frame = requestAnimationFrame(() => {
      document.documentElement.classList.add('dark');
      const storedTheme = getStoredColorTheme();
      const storedCustom = getStoredCustomPalette();
      setColorTheme(storedTheme);
      setCustomPalettes(storedCustom);
      applyPaletteVars(storedTheme, storedCustom[storedTheme]);
      setHistory(getLocalHistory());
      setBookmarks(getSavedBookmarks());

      const storedRange = getStoredTimeRange();
      const storedRegion = getStoredRegion();
      const storedNewsAccess = getStoredNewsAccessFilter();
      setTimeRange(storedRange);
      setRegion(storedRegion);
      setNewsAccessFilter(storedNewsAccess);
      purgeLegacyProviderKeys();
      purgeLegacyEngineStorage();
      fetch('/api/config', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.profile) setSearchProfile(data.profile);
        })
        .catch(() => {});
      fetch('/api/providers', { cache: 'no-store' })
        .then((r) => r.json())
        .then((data) => {
          setProviderKeyStatus(data.configured || {});
          if (typeof data.usedBytes === 'number' && typeof data.maxBytes === 'number') {
            setProviderCookieBytes({ usedBytes: data.usedBytes, maxBytes: data.maxBytes });
          }
        })
        .catch(() => {});

      const params = new URLSearchParams(window.location.search);
      const urlQ = params.get('q');
      const urlCat = params.get('category') as SearchCategory;

      if (urlQ) {
        setQuery(urlQ);
        if (urlCat) setCategory(urlCat);
        setIsSearching(true);
        executeSearchRef.current(urlQ, urlCat || 'all', storedRange, null, storedRegion);
      }
    });

    const onPopState = () => {
      const p = new URLSearchParams(window.location.search);
      const qVal = p.get('q');
      const catVal = (p.get('category') as SearchCategory) || 'all';
      if (qVal) {
        setQuery(qVal);
        setCategory(catVal);
        setIsSearching(true);
        executeSearchRef.current(qVal, catVal);
      } else {
        setIsSearching(false);
        setSearchResponse(null);
        setQuery('');
        setActiveQuery('');
      }
    };
    window.addEventListener('popstate', onPopState);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('popstate', onPopState);
      if (streamAbortRef.current) {
        streamAbortRef.current.abort();
      }
    };
  }, []);

  const handleSelectCategory = (newCat: SearchCategory) => {
    setCategory(newCat);
    setEphemeralEngines(null);
    if (activeQuery) {
      // Strip any active !bang so switching tabs manually is never overridden
      const stripped = activeQuery
        .replace(/(?:^|\s)![a-zA-Z0-9]+(?=\s|$)/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const nextQ = stripped || activeQuery;
      setQuery(nextQ);
      executeSearch(nextQ, newCat, timeRange, null, region);
    } else if (newCat === 'news') {
      const browserLang = typeof navigator !== 'undefined' ? navigator.language || '' : '';
      setIsSearching(true);
      setLoading(true);
      fetch(`/api/news?topic=TOP&region=${encodeURIComponent(region)}&lang=${encodeURIComponent(browserLang)}`)
        .then((res) => res.json())
        .then((data) => {
          setNewsResults(data.items || []);
          setActiveNewsRegion(data.region || undefined);
        })
        .finally(() => setLoading(false));
    }
  };

  const handleGoHome = () => {
    if (streamAbortRef.current) {
      streamAbortRef.current.abort();
    }
    setIsSearching(false);
    setCategory('all');
    setEphemeralEngines(null);
    setSearchResponse(null);
    setNewsResults([]);
    setActiveNewsRegion(undefined);
    setUnifiedAnswer(null);
    setFollowUpTurns([]);
    setFollowUpLoading(false);
    setCurrentPage(1);
    setHasMore(false);
    setQuery('');
    setActiveQuery('');
    const url = new URL(window.location.href);
    url.searchParams.delete('q');
    url.searchParams.delete('category');
    window.history.pushState({}, '', url.toString());
  };

  const handleBookmarkToggle = (result: SearchResult) => {
    toggleSaveBookmark({
      title: result.title,
      url: result.url,
      snippet: result.snippet,
      category: result.category,
    });
    setBookmarks(getSavedBookmarks());
  };

  const refreshLocalData = () => {
    setHistory(getLocalHistory());
    setBookmarks(getSavedBookmarks());
    setProviderKeyStatus({});
  };

  const getColorThemeContainerClass = () => {
    if (colorTheme === 'blue') {
      return 'selection:bg-sky-500/20 selection:text-sky-200';
    }
    if (colorTheme === 'green') {
      return 'selection:bg-emerald-500/20 selection:text-emerald-200';
    }
    return 'selection:bg-neutral-500/20 selection:text-neutral-100';
  };

  const renderSearchResults = () => {
    const results = searchResponse?.results || [];

    if (category === 'images') {
      return (
        <ImagesPageView
          images={results}
          loading={loading}
          query={query}
          onUpdateQuery={setQuery}
          onSearch={(q) => executeSearch(q, 'images')}
          hasMore={hasMore}
          loadingMore={loadingMore}
          onLoadMore={handleLoadMore}
        />
      );
    }

    if (category === 'videos') {
      return (
        <VideosPageView
          videos={results}
          loading={loading}
          query={query}
          onUpdateQuery={setQuery}
          onSearch={(q) => executeSearch(q, 'videos')}
        />
      );
    }

    if (category === 'code') {
      return (
        <CodePageView
          results={results}
          sectionHint={searchResponse?.parsedQuery?.bang?.sectionHint}
          loading={loading}
          query={query}
          onUpdateQuery={setQuery}
          onSearch={(q) => executeSearch(q, 'code')}
          hasMore={hasMore}
          loadingMore={loadingMore}
          onLoadMore={handleLoadMore}
          isBookmarked={(url) => isUrlBookmarked(url)}
          onToggleBookmark={handleBookmarkToggle}
        />
      );
    }

    if (category === 'science') {
      return (
        <AcademiaPageView
          results={results}
          conceptOverview={searchResponse?.conceptOverview}
          sectionHint={searchResponse?.parsedQuery?.bang?.sectionHint}
          loading={loading}
          unifiedAnswer={unifiedAnswer}
          answerLoading={answerLoading}
          onRegenerateAnswer={() => searchResponse && fetchUnifiedAnswer(searchResponse)}
          query={query}
          onUpdateQuery={setQuery}
          onSearch={(q) => executeSearch(q, 'science')}
          hasMore={hasMore}
          loadingMore={loadingMore}
          onLoadMore={handleLoadMore}
          isBookmarked={(url) => isUrlBookmarked(url)}
          onToggleBookmark={handleBookmarkToggle}
        />
      );
    }

    if (category === 'news') {
      return (
        <NewsPageView
          newsItems={newsResults}
          loading={loading}
          query={query}
          onUpdateQuery={setQuery}
          onSearch={(q) => executeSearch(q, 'news')}
          onSelectTopic={(topic) => {
            setQuery(topic);
            executeSearch(topic, 'news');
          }}
          accessFilter={newsAccessFilter}
          onChangeAccessFilter={(next) => {
            setNewsAccessFilter(next);
            setStoredNewsAccessFilter(next);
          }}
          activeRegion={activeNewsRegion ?? searchProfile.news.region}
          isBookmarked={(url) => isUrlBookmarked(url)}
          onToggleBookmark={handleBookmarkToggle}
        />
      );
    }

  const handleAskFollowUp = async (question: string) => {
    if (!searchResponse || !question.trim()) return;
    setFollowUpLoading(true);
    try {
      const res = await fetch('/api/answer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: searchResponse.query,
          results: searchResponse.results.slice(0, 8),
          knowledgeBox: searchResponse.knowledgeBox,
          instantAnswer: searchResponse.instantAnswer,
          followUpQuestion: question,
          followUpHistory: followUpTurns,
        }),
      });
      if (res.ok) {
        const turn: AnswerFollowUpTurn = await res.json();
        setFollowUpTurns((prev) => [...prev, turn]);
      }
    } catch {
      // ignore
    } finally {
      setFollowUpLoading(false);
    }
  };

    return (
      <RegularSearchPage
        searchResponse={searchResponse}
        loading={loading}
        unifiedAnswer={unifiedAnswer}
        answerLoading={answerLoading}
        onRegenerateAnswer={() => {
          setFollowUpTurns([]);
          if (searchResponse) fetchUnifiedAnswer(searchResponse);
        }}
        followUpTurns={followUpTurns}
        followUpLoading={followUpLoading}
        onAskFollowUp={handleAskFollowUp}
        onSearchOpenCoverage={(headline) => executeSearch(headline, 'news')}
        onSelectCategory={handleSelectCategory}
        query={query}
        onUpdateQuery={setQuery}
        onSearch={(q) => executeSearch(q, 'all')}
        isAdvancedOpen={isAdvancedOpen}
        onToggleAdvanced={() => setIsAdvancedOpen(!isAdvancedOpen)}
        onCloseAdvanced={() => setIsAdvancedOpen(false)}
        defaultEngines={currentDefaultEngines}
        ephemeralEngines={ephemeralEngines}
        onToggleEphemeralEngine={handleToggleEphemeralEngine}
        onResetEphemeralEngines={handleResetEphemeralEngines}
        onSaveEnginesAsDefault={handleSaveEnginesAsDefault}
        timeRange={timeRange}
        onChangeTimeRange={handleChangeTimeRange}
        hasMore={hasMore}
        loadingMore={loadingMore}
        onLoadMore={handleLoadMore}
        isBookmarked={(url) => isUrlBookmarked(url)}
        onToggleBookmark={handleBookmarkToggle}
      />
    );
  };

  return (
    <div
      className={`relative isolate min-h-screen flex flex-col text-[var(--ink)] ${getColorThemeContainerClass()}`}
    >
      <SilkBackdrop active={loading || answerLoading} category={category} palette={colorTheme} customColors={customPalettes[colorTheme] ?? null} />
      <SilkOccluder active={loading || answerLoading} category={category} palette={colorTheme} customColors={customPalettes[colorTheme] ?? null} />

      <Navbar
        currentCategory={category}
        onSelectCategory={handleSelectCategory}
        region={region}
        onChangeRegion={handleChangeRegion}
        onOpenPrivacyModal={() => {
          setModalInitialTab('privacy');
          setIsPrivacyModalOpen(true);
        }}
        onGoHome={handleGoHome}
        isSearchActive={isSearching}
      />

      <div className="relative flex-1 flex flex-col">
        <div className="flex-1">
          {!isSearching ? (
            <LandingHero
              query={query}
              onUpdateQuery={setQuery}
              onSearch={(q, cat) => {
                if (cat) setCategory(cat);
                executeSearch(q, cat || category);
              }}
              category={category}
              region={region}
              onSelectCategory={handleSelectCategory}
              history={history}
              bookmarks={bookmarks}
              onRemoveHistory={(id) => {
                removeLocalHistoryItem(id);
                setHistory(getLocalHistory());
              }}
              onClearHistory={() => {
                clearAllLocalHistory();
                setHistory([]);
              }}
              isBookmarked={(url) => isUrlBookmarked(url)}
              onToggleBookmark={handleBookmarkToggle}
            />
          ) : (
            renderSearchResults()
          )}
        </div>

        <PrivacyModal
          isOpen={isPrivacyModalOpen}
          onClose={() => setIsPrivacyModalOpen(false)}
          initialTab={modalInitialTab}
          historyCount={history.length}
          bookmarksCount={bookmarks.length}
          onDataCleared={refreshLocalData}
          colorTheme={colorTheme}
          onChangeColorTheme={handleChangeColorTheme}
          customColors={customPalettes[colorTheme] ?? null}
          onChangeCustomColors={(next) => handleUpdateCustomPalette(colorTheme, next)}
          providerKeyStatus={providerKeyStatus}
          providerCookieBytes={providerCookieBytes}
          onProviderKeysUpdated={handleProviderKeysUpdated}
          searchProfile={searchProfile}
          onProfileUpdated={(updated) => {
            setSearchProfile(updated);
            setEphemeralEngines(null);
          }}
        />

        <footer className="silk-shell mt-auto py-8">
          <div className="silk-card silk-card-sm px-6 py-4 text-[0.8125rem] text-[var(--ink-dim)] flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-4">
              <span className="font-semibold text-[var(--ink)]">Pharol</span>
              <span className="silk-index">Private Metasearch</span>
            </div>

            <div className="flex items-center gap-5 text-[0.8125rem]">
              <span className="text-[var(--ink-faint)]">Local-only history</span>
              <button
                onClick={() => {
                  setModalInitialTab('mcp');
                  setIsPrivacyModalOpen(true);
                }}
                className="hover:underline hover:text-[var(--ink)] transition-colors"
              >
                MCP &amp; Browser Search
              </button>
              <button
                onClick={() => {
                  setModalInitialTab('privacy');
                  setIsPrivacyModalOpen(true);
                }}
                className="hover:underline hover:text-[var(--ink)] transition-colors"
              >
                Settings &amp; Privacy
              </button>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
