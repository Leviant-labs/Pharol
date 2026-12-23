'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Search,
  SlidersHorizontal,
  Bookmark,
  Share2,
  ExternalLink,
  BookOpen,
  Newspaper,
  Check,
  ChevronDown,
  Calculator,
  ArrowLeftRight,
  Clock,
  Palette,
  Terminal,
  Copy,
  Code2,
  FlaskConical,
  ArrowRight,
} from 'lucide-react';
import {
  AnswerFollowUpTurn,
  SearchCategory,
  SearchResponse,
  SearchResult,
  TimeRange,
  UnifiedAnswer,
} from '@/lib/search-types';
import { AdvancedSearchPanel } from './AdvancedSearchPanel';
import { ReaderModeModal } from './ReaderModeModal';
import { UnifiedAnswerBox } from './UnifiedAnswerBox';

interface RegularSearchPageProps {
  searchResponse: SearchResponse | null;
  loading: boolean;
  unifiedAnswer: UnifiedAnswer | null;
  answerLoading: boolean;
  onRegenerateAnswer: () => void;
  followUpTurns?: AnswerFollowUpTurn[];
  followUpLoading?: boolean;
  onAskFollowUp?: (question: string) => void;
  onSearchOpenCoverage?: (headline: string) => void;
  onSelectCategory?: (category: SearchCategory) => void;
  query: string;
  onUpdateQuery: (q: string) => void;
  onSearch: (q: string) => void;
  isAdvancedOpen: boolean;
  onToggleAdvanced: () => void;
  onCloseAdvanced: () => void;
  defaultEngines: string[];
  ephemeralEngines: string[] | null;
  onToggleEphemeralEngine: (eng: string) => void;
  onResetEphemeralEngines: () => void;
  onSaveEnginesAsDefault: (engines: string[]) => Promise<void> | void;
  timeRange: TimeRange;
  onChangeTimeRange: (range: TimeRange) => void;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  isBookmarked: (url: string) => boolean;
  onToggleBookmark: (result: SearchResult) => void;
}

export function RegularSearchPage({
  searchResponse,
  loading,
  unifiedAnswer,
  answerLoading,
  onRegenerateAnswer,
  followUpTurns = [],
  followUpLoading = false,
  onAskFollowUp,
  onSearchOpenCoverage,
  onSelectCategory,
  query,
  onUpdateQuery,
  onSearch,
  isAdvancedOpen,
  onToggleAdvanced,
  onCloseAdvanced,
  defaultEngines,
  ephemeralEngines,
  onToggleEphemeralEngine,
  onResetEphemeralEngines,
  onSaveEnginesAsDefault,
  timeRange,
  onChangeTimeRange,
  hasMore,
  loadingMore,
  onLoadMore,
  isBookmarked,
  onToggleBookmark,
}: RegularSearchPageProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [highlightedUrl, setHighlightedUrl] = useState<string | null>(null);
  const [activeReaderResult, setActiveReaderResult] = useState<SearchResult | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [selectedKbImage, setSelectedKbImage] = useState<{ url: string; forTitle: string } | null>(null);
  const [kbExpanded, setKbExpanded] = useState<string | null>(null);
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const handleCopyLink = (url: string, id: string) => {
    navigator.clipboard.writeText(url);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleCiteClick = (url: string) => {
    setHighlightedUrl(url);
    const el = document.querySelector(`[data-result-url="${CSS.escape(url)}"]`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    setTimeout(() => setHighlightedUrl(null), 2400);
  };

  const results = useMemo(() => searchResponse?.results || [], [searchResponse]);
  const knowledge = searchResponse?.knowledgeBox;
  const news = searchResponse?.newsHighlights || [];

  // Keyboard-first navigation: j/k to move, r for Reader Preview, Enter to open, / to focus search, Esc to clear
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;

      if (activeReaderResult) return;

      if (e.key === '/' && !isTyping) {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if (isTyping) return;

      if (e.key === 'Escape') {
        setFocusedIndex(-1);
        return;
      }

      if (results.length === 0) return;

      if (e.key === 'j' || e.key === 'ArrowDown') {
        e.preventDefault();
        setFocusedIndex((prev) => {
          const next = prev < results.length - 1 ? prev + 1 : 0;
          const el = document.querySelector(`[data-result-index="${next}"]`);
          el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          return next;
        });
      } else if (e.key === 'k' || e.key === 'ArrowUp') {
        e.preventDefault();
        setFocusedIndex((prev) => {
          const next = prev > 0 ? prev - 1 : results.length - 1;
          const el = document.querySelector(`[data-result-index="${next}"]`);
          el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          return next;
        });
      } else if (e.key === 'r' && focusedIndex >= 0 && results[focusedIndex]) {
        e.preventDefault();
        setActiveReaderResult(results[focusedIndex]);
      } else if (
        e.key === 'Enter' &&
        focusedIndex >= 0 &&
        results[focusedIndex] &&
        target?.tagName !== 'BUTTON' &&
        target?.tagName !== 'A'
      ) {
        const link = document.querySelector<HTMLAnchorElement>(
          `[data-result-index="${focusedIndex}"] a[data-result-link]`
        );
        if (link) {
          e.preventDefault();
          link.click();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [results, focusedIndex, activeReaderResult]);

  const isLogoLikeImage = (src: string) =>
    /\.svg(?:\.png)?(?:$|\?)|logo|emblem|coat_of_arms|flag_of|wordmark|icon/i.test(src);

  const kbImagesList = useMemo(() => {
    if (!knowledge) return [];
    const list = [
      ...(knowledge.thumbnail ? [knowledge.thumbnail] : []),
      ...(knowledge.images || []),
    ];
    const unique: string[] = [];
    const seenKeys = new Set<string>();
    const canonicalImgKey = (src: string) => {
      try {
        const clean = src.split('?')[0].toLowerCase();
        const thumbMatch = clean.match(/\/\d+px-([^/]+)$/);
        if (thumbMatch) return decodeURIComponent(thumbMatch[1]);
        const parts = clean.split('/');
        return decodeURIComponent(parts[parts.length - 1] || clean);
      } catch {
        return src.toLowerCase();
      }
    };
    for (const img of list) {
      if (!img || failedImages[img]) continue;
      const key = canonicalImgKey(img);
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        unique.push(img);
      }
    }
    return unique.slice(0, 4);
  }, [knowledge, failedImages]);

  const activeKbImage =
    selectedKbImage &&
    knowledge &&
    selectedKbImage.forTitle === knowledge.title &&
    !failedImages[selectedKbImage.url]
      ? selectedKbImage.url
      : kbImagesList[0];

  const isKbExtractExpanded = Boolean(knowledge && kbExpanded === knowledge.title);

  const timeRangeLabels: Record<TimeRange, string> = {
    all: '',
    day: 'Past 24h',
    week: 'Past week',
    month: 'Past month',
    year: 'Past year',
  };

  return (
    <div className="silk-shell py-7">
      {/* Search Bar Header */}
      <div className="mb-7">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSearch(query);
          }}
          className="silk-card silk-dock flex items-center gap-2.5 px-2 py-1.5 max-w-4xl focus-within:ring-2 focus-within:ring-sapphire/35"
        >
          <div className="relative flex-1 min-w-0">
            <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-[var(--ink-faint)]">
              <Search className="h-4 w-4" />
            </div>
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => onUpdateQuery(e.target.value)}
              placeholder="Search, use operators (site:, filetype:), or !bangs (!gh, !docs, !deepwiki, !pkg, !arxiv, !dataset)..."
              aria-label="Search query"
              className="silk-input py-2 pl-10 pr-16 text-sm"
            />
            {query && (
              <button
                type="button"
                onClick={() => onUpdateQuery('')}
                className="silk-ctl silk-ctl-sm absolute right-1.5 top-1/2 -translate-y-1/2 text-xs text-[var(--ink-dim)]"
              >
                Clear
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleAdvanced}
            aria-expanded={isAdvancedOpen}
            aria-label="Toggle advanced search options"
            className={`silk-ctl silk-ctl-md shrink-0 whitespace-nowrap font-medium ${
              isAdvancedOpen ? 'silk-ctl-active' : ''
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
            <span className="hidden sm:inline">Filters</span>
          </button>

          <button
            type="submit"
            className="silk-ctl silk-ctl-md silk-tint-sapphire shrink-0 whitespace-nowrap font-medium text-[var(--ink)]"
          >
            Search
          </button>
        </form>

        {searchResponse && (
          <div className="flex items-center justify-between gap-4 text-[0.8125rem] text-[var(--ink-dim)] mt-3 px-0.5 max-w-4xl">
            <div className="flex items-center gap-2 min-w-0">
              <span className="silk-url text-xs shrink-0">
                {searchResponse.totalResults} results ·{' '}
                {searchResponse.cacheHit ? `cached · ${searchResponse.timeTakenMs} ms` : `${searchResponse.timeTakenMs} ms`}
              </span>
              {timeRange !== 'all' && (
                <>
                  <span aria-hidden="true" className="shrink-0">·</span>
                  <span className="silk-url text-xs text-[var(--ink)] shrink-0">
                    {timeRangeLabels[timeRange]}
                  </span>
                </>
              )}
              {searchResponse.enginesUsed.length > 0 && (
                <>
                  <span aria-hidden="true" className="shrink-0 hidden sm:inline">·</span>
                  <span className="truncate text-xs hidden sm:inline">
                    {searchResponse.enginesUsed.join(', ')}
                  </span>
                </>
              )}
            </div>
            <span className="hidden md:inline shrink-0 silk-url text-[var(--ink-faint)]">
              j/k navigate · r preview · / search
            </span>
          </div>
        )}
      </div>

      <AdvancedSearchPanel
        isOpen={isAdvancedOpen}
        onClose={onCloseAdvanced}
        query={query}
        onUpdateQuery={onUpdateQuery}
        onApplyAndSearch={() => onSearch(query)}
        defaultEngines={defaultEngines}
        ephemeralEngines={ephemeralEngines}
        onToggleEphemeralEngine={onToggleEphemeralEngine}
        onResetEphemeralEngines={onResetEphemeralEngines}
        onSaveEnginesAsDefault={onSaveEnginesAsDefault}
        timeRange={timeRange}
        onChangeTimeRange={onChangeTimeRange}
        engineHealth={searchResponse?.engineHealth}
      />

      {/* Main 2-Column Layout */}
      <div className="silk-layout items-start">
        <main className="min-w-0" aria-label="Search Results">
          {/* Zero-Hop Deterministic Utility Card (Calculator / Converter / Clock / Color / Dev) */}
          {searchResponse?.instantAnswer?.kind &&
            searchResponse.instantAnswer.kind !== 'encyclopedia' && (
              <section
                aria-label={searchResponse.instantAnswer.source}
                className="silk-card mb-6 p-4 sm:p-5"
              >
                <div className="flex items-center justify-between gap-3 mb-3">
                  <div className="flex items-center gap-2 text-xs font-medium text-[var(--ink-dim)]">
                    {searchResponse.instantAnswer.kind === 'calculator' ? (
                      <Calculator className="h-3.5 w-3.5 text-sapphire" />
                    ) : searchResponse.instantAnswer.kind === 'converter' ? (
                      <ArrowLeftRight className="h-3.5 w-3.5 text-sapphire" />
                    ) : searchResponse.instantAnswer.kind === 'timezone' ? (
                      <Clock className="h-3.5 w-3.5 text-sapphire" />
                    ) : searchResponse.instantAnswer.kind === 'color' ? (
                      <Palette className="h-3.5 w-3.5 text-sapphire" />
                    ) : (
                      <Terminal className="h-3.5 w-3.5 text-sapphire" />
                    )}
                    <span>
                      {searchResponse.instantAnswer.source}
                      {searchResponse.instantAnswer.heading
                        ? ` · ${searchResponse.instantAnswer.heading}`
                        : ''}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyLink(searchResponse.instantAnswer!.text, 'instant-util')}
                    className={`silk-ctl silk-ctl-sm text-xs font-medium shrink-0 ${
                      copiedId === 'instant-util' ? 'silk-ctl-active silk-tint-jade' : ''
                    }`}
                    aria-label="Copy utility result"
                  >
                    {copiedId === 'instant-util' ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-jade" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="silk-well px-4 py-3.5 text-left">
                  <div className="text-xl sm:text-2xl font-bold tracking-tight text-white font-mono break-all">
                    {searchResponse.instantAnswer.text}
                  </div>
                  {searchResponse.instantAnswer.detail && (
                    <div className="mt-1 text-xs text-[var(--ink-dim)] truncate">
                      {searchResponse.instantAnswer.detail}
                    </div>
                  )}
                </div>
              </section>
            )}

          {/* Cross-Vertical Intent Sections (`Docs, Wikis & Repositories` / `Scholarly Literature`) */}
          {!loading &&
            searchResponse?.intentSections &&
            searchResponse.intentSections.length > 0 &&
            searchResponse.intentSections.map((strip) => (
              <section
                key={strip.id}
                aria-label={strip.title}
                className="silk-card mb-6 p-5 sm:p-6 text-left"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5">
                  <div className="flex items-center gap-2 text-xs">
                    {strip.category === 'code' ? (
                      <Code2 className="h-4 w-4 text-sapphire shrink-0" />
                    ) : (
                      <FlaskConical className="h-4 w-4 text-jade shrink-0" />
                    )}
                    <span className="font-semibold text-white">
                      {strip.title}
                    </span>
                    <span className="hidden sm:inline text-[var(--ink-faint)]">·</span>
                    <span className="hidden sm:inline silk-index">
                      {strip.subtitle}
                    </span>
                  </div>
                  {onSelectCategory && (
                    <button
                      type="button"
                      onClick={() => onSelectCategory(strip.category)}
                      className="silk-ctl silk-ctl-sm text-[11px] font-medium"
                    >
                      <span>View all in {strip.category === 'code' ? 'Code' : 'Science'}</span>
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {strip.items.slice(0, 3).map((item) => (
                    <div
                      key={item.id}
                      className="silk-well p-3.5 flex flex-col justify-between gap-2"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 silk-url text-[10px] text-[var(--ink-faint)] mb-1">
                          <span className="truncate">{item.engine}</span>
                          {item.version && <span>v{item.version}</span>}
                        </div>
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs font-semibold text-white hover:underline line-clamp-2 leading-snug"
                        >
                          {item.title}
                        </a>
                        <p className="mt-1 text-[11px] text-[var(--ink-dim)] line-clamp-2 leading-snug">
                          {item.snippet}
                        </p>
                      </div>
                      <div className="flex items-center justify-between text-[11px] pt-1">
                        <button
                          type="button"
                          onClick={() => setActiveReaderResult(item)}
                          className="silk-ctl silk-ctl-sm text-[11px] font-medium"
                        >
                          Preview
                        </button>
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 text-[var(--ink-dim)] hover:text-white"
                        >
                          <span>Open</span>
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ))}

          {loading ? (
            <div className="silk-card px-5 sm:px-7 py-3">
              {[1, 2, 3, 4, 5].map((n) => (
                <div key={n} className="py-5 animate-pulse space-y-2.5">
                  <div className="h-3 w-48 rounded bg-white/10" />
                  <div className="h-5 w-3/4 rounded bg-white/15" />
                  <div className="h-3.5 w-full rounded bg-white/10" />
                  <div className="h-3.5 w-5/6 rounded bg-white/10" />
                </div>
              ))}
            </div>
          ) : results.length > 0 ? (
            <>
              <div className="silk-card px-4 sm:px-6 py-3">
                <div className="space-y-1">
                {results.map((result, idx) => {
                  const bookmarked = isBookmarked(result.url);
                  const isHighlighted = highlightedUrl === result.url;
                  const isFocused = focusedIndex === idx;
                  return (
                    <article
                      key={result.id}
                      data-result-url={result.url}
                      data-result-index={idx}
                      onClick={() => setFocusedIndex(idx)}
                      className={`group rounded-3xl px-3.5 py-4 transition-colors text-left ${
                        isHighlighted || isFocused
                          ? 'bg-white/[0.07] ring-1 ring-sapphire/30'
                          : 'hover:bg-white/[0.035]'
                      }`}
                    >
                      {/* Quiet unboxed metadata line */}
                      <div className="flex items-center justify-between gap-3 text-[0.8125rem] text-[var(--ink-dim)] mb-1.5">
                        <span className="truncate silk-url">
                          {result.displayedUrl}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0 silk-url text-[var(--ink-faint)]">
                          <span>{result.engine}</span>
                          {result.publishedDate && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{result.publishedDate}</span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0 flex-1">
                          {/* Title */}
                          <h3 className="text-[1.1875rem] font-semibold text-white leading-snug">
                            <a
                              data-result-link="true"
                              href={result.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="hover:underline"
                            >
                              {result.title}
                            </a>
                          </h3>

                          {/* Snippet */}
                          <p className="mt-1.5 text-[0.9375rem] text-[var(--ink-dim)] leading-[1.6] [text-wrap:pretty] line-clamp-3">
                            {result.snippet}
                          </p>
                        </div>

                        {result.thumbnail && !failedImages[result.thumbnail] && (
                          <button
                            type="button"
                            onClick={() => setActiveReaderResult(result)}
                            aria-label={`Preview ${result.title}`}
                            className="shrink-0 mt-0.5 h-16 w-22 overflow-hidden rounded-2xl border border-white/10 bg-black/25"
                          >
                            <img
                              src={result.thumbnail}
                              alt={result.title}
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setFailedImages((prev) => ({
                                  ...prev,
                                  [result.thumbnail!]: true,
                                }))
                              }
                              className={`h-full w-full ${
                                isLogoLikeImage(result.thumbnail)
                                  ? 'object-contain p-1.5'
                                  : 'object-cover'
                              }`}
                            />
                          </button>
                        )}
                      </div>

                    {/* Quiet inline actions (progressive hover disclosure on desktop, touch-safe on mobile) */}
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-[0.8125rem] text-[var(--ink-dim)]">
                      <button
                        type="button"
                        onClick={() => setActiveReaderResult(result)}
                        className="silk-ctl silk-ctl-sm text-xs font-medium"
                      >
                        <BookOpen className="h-3.5 w-3.5" />
                        <span>Read Preview</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onToggleBookmark(result)}
                        className={`silk-ctl silk-ctl-sm text-xs transition-all ${
                          bookmarked
                            ? 'silk-ctl-active font-medium opacity-100'
                            : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 max-sm:opacity-100 [@media(hover:none)]:opacity-100'
                        }`}
                      >
                        <Bookmark
                          className={`h-3.5 w-3.5 ${bookmarked ? 'fill-current' : ''}`}
                        />
                        <span>{bookmarked ? 'Saved' : 'Save'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleCopyLink(result.url, result.id)}
                        className="silk-ctl silk-ctl-sm text-xs opacity-0 group-hover:opacity-100 focus-visible:opacity-100 max-sm:opacity-100 [@media(hover:none)]:opacity-100 transition-all"
                      >
                        {copiedId === result.id ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-jade" />
                            <span className="text-jade">Copied</span>
                          </>
                        ) : (
                          <>
                            <Share2 className="h-3.5 w-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>

                      <a
                        href={result.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="ml-auto inline-flex items-center gap-1 text-xs opacity-60 group-hover:opacity-100 max-sm:opacity-100 [@media(hover:none)]:opacity-100 hover:underline text-[var(--ink-dim)] hover:text-white transition-opacity"
                      >
                        <span>Open</span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </article>
                  );
                })}
                </div>
              </div>

              {hasMore && (
                <div className="pt-6 pb-2 flex justify-center">
                  <button
                    type="button"
                    onClick={onLoadMore}
                    disabled={loadingMore}
                    className="silk-ctl silk-ctl-md text-xs font-medium disabled:opacity-60"
                  >
                    <ChevronDown className="h-3.5 w-3.5" />
                    <span>{loadingMore ? 'Loading more results...' : 'Load More Results'}</span>
                  </button>
                </div>
              )}

              {searchResponse?.relatedTopics && searchResponse.relatedTopics.length > 0 && (
                <section
                  aria-label="Related Searches"
                  className="silk-card mt-7 p-5 sm:p-6 text-left"
                >
                  <div className="silk-index mb-3">
                    Related Searches
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {searchResponse.relatedTopics.map((topic) => (
                      <button
                        key={topic}
                        type="button"
                        onClick={() => {
                          onUpdateQuery(topic);
                          onSearch(topic);
                        }}
                        className="silk-ctl silk-ctl-sm text-xs font-medium"
                      >
                        <Search className="h-3 w-3 text-sapphire shrink-0" />
                        <span>{topic}</span>
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </>
          ) : (
            <div className="silk-card p-10 text-center">
              <p className="text-sm font-medium text-[var(--ink)]">
                No matching results found
              </p>
              <p className="mt-1 text-xs text-[var(--ink-dim)]">
                Try broader keywords or adjust your active filters.
              </p>
            </div>
          )}
        </main>

        {/* Right Rail: Unified AI Answer (top) + Encyclopedia Knowledge + News Highlights */}
        <aside className="silk-rail space-y-6" aria-label="Unified Answer, Knowledge and News Highlights">
          {!loading && results.length > 0 && (
            <UnifiedAnswerBox
              answer={unifiedAnswer}
              loading={answerLoading}
              onRegenerate={onRegenerateAnswer}
              onCiteClick={handleCiteClick}
              followUpTurns={followUpTurns}
              followUpLoading={followUpLoading}
              onAskFollowUp={onAskFollowUp}
              onPreviewCitation={(cite) =>
                setActiveReaderResult({
                  id: `cite-${cite.url}`,
                  title: cite.title,
                  url: cite.url,
                  displayedUrl: cite.domain,
                  snippet: '',
                  engine: 'source',
                  category: 'all',
                })
              }
            />
          )}

          {knowledge && (
            <div className="silk-card p-5 sm:p-6">
              <div className="flex items-center justify-between pb-3 text-xs">
                <div className="flex items-center gap-2 font-semibold text-white">
                  <BookOpen className="h-3.5 w-3.5 text-sapphire" />
                  <span>{knowledge.source || 'Encyclopedia'}</span>
                </div>
                <a
                  href={knowledge.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[var(--ink-faint)] hover:text-white"
                  aria-label="Open encyclopedia entry"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>

              <div className="text-left">
                {activeKbImage && (
                  <div className="mb-3.5 space-y-2">
                    <div className="overflow-hidden rounded-2xl border border-white/10 bg-black/25">
                      <img
                        key={activeKbImage}
                        src={activeKbImage}
                        alt={knowledge.title}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedImages((prev) => ({ ...prev, [activeKbImage]: true }))
                        }
                        className={`w-full ${
                          isLogoLikeImage(activeKbImage)
                            ? 'h-40 object-contain p-3'
                            : 'h-44 object-cover object-center'
                        }`}
                      />
                    </div>
                    {kbImagesList.length > 1 && (
                      <div className="grid grid-cols-4 gap-1.5">
                        {kbImagesList.map((imgUrl, idx) => {
                          const selected = imgUrl === activeKbImage;
                          return (
                            <button
                              key={imgUrl}
                              type="button"
                              onClick={() =>
                                setSelectedKbImage({ url: imgUrl, forTitle: knowledge.title })
                              }
                              aria-label={`View image ${idx + 1} for ${knowledge.title}`}
                              className={`overflow-hidden rounded-xl border h-12 bg-black/25 transition-all ${
                                selected
                                  ? 'border-white/40 ring-1 ring-sapphire/60'
                                  : 'border-white/10 opacity-75 hover:opacity-100'
                              }`}
                            >
                              <img
                                src={imgUrl}
                                alt=""
                                referrerPolicy="no-referrer"
                                onError={() =>
                                  setFailedImages((prev) => ({ ...prev, [imgUrl]: true }))
                                }
                                className={`h-full w-full ${
                                  isLogoLikeImage(imgUrl)
                                    ? 'object-contain p-1'
                                    : 'object-cover object-center'
                                }`}
                              />
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                <h4 className="text-lg font-semibold text-white">
                  {knowledge.title}
                </h4>

                {knowledge.subtitle && (
                  <div className="text-sm text-[var(--ink-dim)] mt-0.5">
                    {knowledge.subtitle}
                  </div>
                )}

                {(knowledge.extract || (knowledge.attributes && knowledge.attributes.length > 0)) && (
                  <div className="silk-well mt-3.5 p-4">
                    {knowledge.extract && (
                      <div>
                        <p
                          className={`text-sm text-[var(--ink-dim)] leading-[1.6] [text-wrap:pretty] ${
                            isKbExtractExpanded ? '' : 'line-clamp-6'
                          }`}
                        >
                          {knowledge.extract}
                        </p>
                        {knowledge.extract.length > 260 && (
                          <button
                            type="button"
                            onClick={() =>
                              setKbExpanded(isKbExtractExpanded ? null : knowledge.title)
                            }
                            className="silk-ctl silk-ctl-sm mt-2 text-xs font-medium"
                          >
                            {isKbExtractExpanded ? 'Show less' : 'Read more'}
                          </button>
                        )}
                      </div>
                    )}

                    {knowledge.attributes && knowledge.attributes.length > 0 && (
                      <div className="silk-hairline mt-3.5 pt-3.5 space-y-2 text-[0.8125rem]">
                        {knowledge.attributes.map((attr, idx) => (
                          <div key={idx} className="flex justify-between gap-2 text-[var(--ink-dim)]">
                            <span className="font-medium text-[var(--ink)]">{attr.label}</span>
                            <span className="truncate">{attr.value}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="mt-4 pt-2 flex items-center justify-between text-[0.8125rem]">
                  <button
                    type="button"
                    onClick={() =>
                      setActiveReaderResult({
                        id: 'wiki-lead',
                        title: knowledge.title,
                        url: knowledge.url,
                        displayedUrl: knowledge.source || 'Wikipedia',
                        snippet: knowledge.extract,
                        engine: 'wikipedia',
                        category: 'all',
                        thumbnail: activeKbImage || knowledge.thumbnail,
                      })
                    }
                    className="silk-ctl silk-ctl-sm font-medium"
                  >
                    <BookOpen className="h-4 w-4" />
                    <span>Read Full Entry</span>
                  </button>
                  <a
                    href={knowledge.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[var(--ink-dim)] hover:text-white hover:underline"
                  >
                    Source →
                  </a>
                </div>
              </div>
            </div>
          )}

          {news && news.length > 0 && (
            <div className="silk-card p-6">
              <div className="flex items-center gap-2 pb-3.5 text-sm font-semibold text-white">
                <Newspaper className="h-4 w-4 text-amber" />
                <span>Recent Coverage</span>
              </div>

              <div className="space-y-1.5">
                {news.slice(0, 4).map((item, idx) => {
                  const hasThumb = Boolean(item.thumbnail) && !failedImages[item.thumbnail!];
                  const showSnippet =
                    item.snippet &&
                    item.snippet.trim().toLowerCase() !== item.title.trim().toLowerCase();
                  return (
                    <div
                      key={item.id || idx}
                      className="rounded-2xl px-3 py-2.5 -mx-3 text-left transition-colors hover:bg-white/[0.04]"
                    >
                      <div className="flex items-start gap-3">
                        {hasThumb && (
                          <button
                            type="button"
                            onClick={() => setActiveReaderResult(item)}
                            className="shrink-0 mt-0.5 h-13 w-15 overflow-hidden rounded-xl border border-white/10 bg-black/25"
                            aria-label={`Preview ${item.title}`}
                          >
                            <img
                              src={item.thumbnail}
                              alt=""
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setFailedImages((prev) => ({
                                  ...prev,
                                  [item.thumbnail!]: true,
                                }))
                              }
                              className="h-full w-full object-cover"
                            />
                          </button>
                        )}
                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => setActiveReaderResult(item)}
                            className="text-left text-sm font-medium text-white hover:underline line-clamp-2 leading-snug"
                          >
                            {item.title}
                          </button>
                          {showSnippet && (
                            <p className="mt-1 text-[0.8125rem] text-[var(--ink-dim)] line-clamp-2 leading-snug">
                              {item.snippet}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-xs text-[var(--ink-dim)]">
                        <span className="truncate max-w-[150px] silk-url">{item.displayedUrl}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          {item.publishedDate && <span>{item.publishedDate}</span>}
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hover:text-white"
                            aria-label={`Open ${item.title}`}
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </aside>
      </div>

      {activeReaderResult && (
        <ReaderModeModal
          url={activeReaderResult.url}
          initialTitle={activeReaderResult.title}
          initialSnippet={activeReaderResult.snippet}
          initialThumbnail={activeReaderResult.thumbnail}
          onClose={() => setActiveReaderResult(null)}
          isBookmarked={isBookmarked}
          onToggleBookmark={onToggleBookmark}
          onSearchOpenCoverage={onSearchOpenCoverage}
        />
      )}
    </div>
  );
}
