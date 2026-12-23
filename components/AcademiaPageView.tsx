'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  BookOpen,
  ExternalLink,
  Quote,
  Bookmark,
  Check,
  Download,
  ChevronDown,
  Library,
  Sparkles,
} from 'lucide-react';
import {
  ConceptOverview,
  ScienceSection,
  SearchResult,
  UnifiedAnswer,
} from '@/lib/search-types';
import { ReaderModeModal } from './ReaderModeModal';
import { UnifiedAnswerBox } from './UnifiedAnswerBox';
import { SilkTrack } from './SilkTrack';

interface AcademiaPageViewProps {
  results: SearchResult[];
  conceptOverview?: ConceptOverview | null;
  sectionHint?: string;
  loading: boolean;
  unifiedAnswer: UnifiedAnswer | null;
  answerLoading: boolean;
  onRegenerateAnswer: () => void;
  query: string;
  onUpdateQuery: (q: string) => void;
  onSearch: (q: string) => void;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  isBookmarked: (url: string) => boolean;
  onToggleBookmark: (result: SearchResult) => void;
}

export function AcademiaPageView({
  results,
  conceptOverview,
  sectionHint,
  loading,
  unifiedAnswer,
  answerLoading,
  onRegenerateAnswer,
  query,
  onUpdateQuery,
  onSearch,
  hasMore,
  loadingMore,
  onLoadMore,
  isBookmarked,
  onToggleBookmark,
}: AcademiaPageViewProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const contextKey = `${query}::${sectionHint || ''}`;
  const defaultSection: ScienceSection =
    sectionHint === 'papers' || sectionHint === 'preprints' || sectionHint === 'datasets'
      ? sectionHint
      : 'all';
  const [sectionOverride, setSectionOverride] = useState<{
    key: string;
    value: ScienceSection;
  } | null>(null);
  const [sourceOverride, setSourceOverride] = useState<{
    key: string;
    value: string;
  } | null>(null);
  const sectionFilter =
    sectionOverride?.key === contextKey ? sectionOverride.value : defaultSection;
  const sourceFilter =
    sourceOverride?.key === contextKey ? sourceOverride.value : 'all';
  const [activePaper, setActivePaper] = useState<SearchResult | null>(null);
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const handleCopyCitation = (item: SearchResult) => {
    const authorsStr = item.authors?.length ? `${item.authors.join(', ')}. ` : '';
    const citation = `${authorsStr}${item.title}. ${item.journal || ''} (${item.publishedDate || 'n.d.'}). ${
      item.doi ? `https://doi.org/${item.doi}` : item.url
    }`;
    navigator.clipboard.writeText(citation);
    setCopiedId(item.id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const inferScienceSection = (item: SearchResult): Exclude<ScienceSection, 'all'> => {
    if (item.scienceSection) return item.scienceSection;
    const eng = item.engine.toLowerCase();
    if (eng.includes('arxiv') || eng.includes('hal') || eng.includes('inspire')) return 'preprints';
    if (eng.includes('datacite')) return 'datasets';
    return 'papers';
  };

  const sections: Array<{ id: ScienceSection; label: string }> = [
    { id: 'all', label: 'All Scholarly Works' },
    { id: 'papers', label: 'Peer-Reviewed Papers' },
    { id: 'preprints', label: 'Preprints' },
    { id: 'datasets', label: 'Datasets & Software' },
  ];

  const sources = [
    { id: 'all', label: 'All Sources' },
    { id: 'openalex', label: 'OpenAlex' },
    { id: 'semanticscholar', label: 'Semantic Scholar' },
    { id: 'openaire', label: 'OpenAIRE' },
    { id: 'europepmc', label: 'Europe PMC' },
    { id: 'pubmed', label: 'PubMed' },
    { id: 'arxiv', label: 'arXiv' },
    { id: 'inspire', label: 'INSPIRE-HEP' },
    { id: 'crossref', label: 'CrossRef' },
    { id: 'hal', label: 'HAL' },
    { id: 'datacite', label: 'DataCite' },
    { id: 'core', label: 'CORE' },
    { id: 'exa', label: 'Exa Science' },
    { id: 'keenable', label: 'Keenable' },
    { id: 'parallel', label: 'Parallel' },
    { id: 'jina-search', label: 'Jina Science' },
  ];

  const sectionFiltered =
    sectionFilter === 'all'
      ? results
      : results.filter((r) => inferScienceSection(r) === sectionFilter);

  const displayedResults =
    sourceFilter === 'all'
      ? sectionFiltered
      : sectionFiltered.filter((r) => r.engine.toLowerCase().includes(sourceFilter));

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;

      if (activePaper) return;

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
      if (displayedResults.length === 0) return;

      if (e.key === 'j' || e.key === 'ArrowDown') {
        e.preventDefault();
        setFocusedIndex((prev) => {
          const next = prev < displayedResults.length - 1 ? prev + 1 : 0;
          document
            .querySelector(`[data-paper-index="${next}"]`)
            ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          return next;
        });
      } else if (e.key === 'k' || e.key === 'ArrowUp') {
        e.preventDefault();
        setFocusedIndex((prev) => {
          const next = prev > 0 ? prev - 1 : displayedResults.length - 1;
          document
            .querySelector(`[data-paper-index="${next}"]`)
            ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          return next;
        });
      } else if (e.key === 'r' && focusedIndex >= 0 && displayedResults[focusedIndex]) {
        e.preventDefault();
        setActivePaper(displayedResults[focusedIndex]);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [displayedResults, focusedIndex, activePaper]);

  return (
    <div className="silk-shell py-7">
      {/* Search Header */}
      <div className="mb-7 space-y-3">
        <div className="silk-index">01 / Academia</div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSearch(query);
          }}
          className="flex items-center gap-2.5 max-w-4xl"
        >
          <div className="silk-card silk-dock flex flex-1 items-center gap-2 px-4 py-1.5">
            <Search className="h-4 w-4 shrink-0 text-[var(--ink-dim)]" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => onUpdateQuery(e.target.value)}
              placeholder="Search OpenAlex, Europe PMC, CrossRef, arXiv, Semantic Scholar, INSPIRE-HEP, Exa..."
              aria-label="Search academic literature"
              className="silk-input py-2 text-sm"
            />
            {query && (
              <button
                type="button"
                onClick={() => onUpdateQuery('')}
                className="shrink-0 text-xs text-[var(--ink-dim)] hover:text-[var(--ink)]"
              >
                Clear
              </button>
            )}
          </div>
          <button
            type="submit"
            className="silk-ctl silk-ctl-md silk-tint-sapphire text-[var(--ink)] shrink-0 whitespace-nowrap"
          >
            Search Papers
          </button>
        </form>

        {/* Science Section tabs */}
        <SilkTrack
          className="max-w-full overflow-x-auto"
          role="tablist"
          aria-label="Scholarly work section"
        >
          {sections.map((sec) => {
            const count =
              sec.id === 'all'
                ? results.length
                : results.filter((r) => inferScienceSection(r) === sec.id).length;
            return (
              <button
                key={sec.id}
                type="button"
                role="tab"
                aria-selected={sectionFilter === sec.id ? 'true' : 'false'}
                onClick={() => {
                  setSectionOverride({ key: contextKey, value: sec.id });
                  setSourceOverride({ key: contextKey, value: 'all' });
                }}
                className="silk-track-item"
              >
                {sec.label} {results.length > 0 ? `(${count})` : ''}
              </button>
            );
          })}
        </SilkTrack>

        {/* Dynamic Repository source filter track */}
        {results.length > 0 && (
          <SilkTrack
            className="max-w-full overflow-x-auto"
            aria-label="Filter by repository source"
          >
            {sources.map((src) => {
              const count =
                src.id === 'all'
                  ? sectionFiltered.length
                  : sectionFiltered.filter((r) => r.engine.toLowerCase().includes(src.id)).length;
              if (src.id !== 'all' && count === 0) return null;
              return (
                <button
                  key={src.id}
                  type="button"
                  aria-current={sourceFilter === src.id ? 'true' : undefined}
                  onClick={() => setSourceOverride({ key: contextKey, value: src.id })}
                  className="silk-track-item"
                >
                  {src.label} ({count})
                </button>
              );
            })}
          </SilkTrack>
        )}
      </div>

      {/* Separated Concept Overview / Academic Wiki Card (explicitly isolated from paper rankings) */}
      {!loading && conceptOverview && (
        <section
          aria-label="Background Concept Reference"
          className="silk-card silk-card-lg mb-6 p-5 sm:p-6 text-left"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <Library className="h-3.5 w-3.5 text-[var(--accent-primary)] shrink-0" />
              <span className="silk-index">Reference</span>
              <span className="font-semibold text-[var(--ink)]">
                {conceptOverview.source}
              </span>
              {conceptOverview.taxonomy && conceptOverview.taxonomy.length > 0 && (
                <>
                  <span aria-hidden="true" className="text-[var(--ink-faint)]">·</span>
                  <span className="truncate text-[11px] text-[var(--ink-dim)]">
                    {conceptOverview.taxonomy.join(' › ')}
                  </span>
                </>
              )}
            </div>
            <span className="silk-url text-[11px] text-[var(--ink-faint)] whitespace-nowrap">
              Background Concept Reference · Excluded from Paper Ranking
            </span>
          </div>

          <div className="pt-3 silk-hairline grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className={conceptOverview.secondaryReference ? 'lg:col-span-8' : 'lg:col-span-12'}>
              <h2 className="text-lg font-bold tracking-tight text-[var(--ink)]">
                {conceptOverview.title}
              </h2>
              <p className="mt-2 text-xs sm:text-[13px] text-[var(--ink-dim)] leading-relaxed line-clamp-4">
                {conceptOverview.summary}
              </p>

              {conceptOverview.attributes && conceptOverview.attributes.length > 0 && (
                <div className="mt-3 silk-well flex flex-wrap gap-x-4 gap-y-1.5 px-3.5 py-2.5 text-[11px] font-mono text-[var(--ink-dim)]">
                  {conceptOverview.attributes.map((attr, idx) => (
                    <span key={idx} className="whitespace-nowrap">
                      <span className="text-[var(--ink-faint)]">{attr.label}: </span>
                      <span className="font-semibold text-[var(--ink)]">{attr.value}</span>
                    </span>
                  ))}
                </div>
              )}

              {conceptOverview.relatedConcepts && conceptOverview.relatedConcepts.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px]">
                  <span className="silk-micro">Related topics</span>
                  {conceptOverview.relatedConcepts.map((kw, idx) => {
                    const label =
                      typeof kw === 'string'
                        ? kw
                        : kw && typeof kw === 'object' && 'display_name' in (kw as object)
                          ? String((kw as { display_name?: unknown }).display_name || '')
                          : '';
                    if (!label) return null;
                    return (
                      <button
                        key={`${label}-${idx}`}
                        type="button"
                        onClick={() => {
                          onUpdateQuery(label);
                          onSearch(label);
                        }}
                        className="text-[var(--ink-dim)] hover:text-[var(--accent-primary)] hover:underline transition-colors"
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="mt-4 flex flex-wrap items-center gap-3 text-xs">
                <button
                  type="button"
                  onClick={() =>
                    setActivePaper({
                      id: 'concept-overview-entry',
                      title: conceptOverview.title,
                      url: conceptOverview.url,
                      displayedUrl: conceptOverview.source,
                      snippet: conceptOverview.summary,
                      engine: 'wikipedia',
                      category: 'science',
                    })
                  }
                  className="silk-ctl silk-ctl-sm silk-tint-sapphire inline-flex items-center gap-1.5 font-medium text-[var(--ink)]"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  <span>Read Full Concept Entry</span>
                </button>
                <a
                  href={conceptOverview.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[var(--ink-dim)] hover:text-[var(--ink)] hover:underline"
                >
                  <span>Open Reference</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>

            {conceptOverview.secondaryReference && (
              <div className="lg:col-span-4 silk-well p-4 space-y-2">
                <div className="silk-index">
                  {conceptOverview.secondaryReference.source}
                </div>
                <div className="text-sm font-semibold text-[var(--ink)] leading-snug">
                  {conceptOverview.secondaryReference.title}
                </div>
                {conceptOverview.secondaryReference.snippet && (
                  <p className="text-[11px] text-[var(--ink-dim)] leading-relaxed line-clamp-3">
                    {conceptOverview.secondaryReference.snippet}
                  </p>
                )}
                <div className="pt-1 flex flex-wrap items-center gap-3 text-[11px]">
                  <button
                    type="button"
                    onClick={() =>
                      setActivePaper({
                        id: 'concept-sep-entry',
                        title: conceptOverview.secondaryReference!.title,
                        url: conceptOverview.secondaryReference!.url,
                        displayedUrl: 'plato.stanford.edu',
                        snippet: conceptOverview.secondaryReference!.snippet || '',
                        engine: 'sep',
                        category: 'science',
                      })
                    }
                    className="silk-ctl silk-ctl-sm silk-tint-sapphire font-medium text-[var(--ink)]"
                  >
                    Read Preview
                  </button>
                  <a
                    href={conceptOverview.secondaryReference.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[var(--ink-dim)] hover:text-[var(--ink)] hover:underline"
                  >
                    <span>SEP Entry</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {!loading && results.length > 0 && (
        <UnifiedAnswerBox
          className="mb-6"
          answer={unifiedAnswer}
          loading={answerLoading}
          onRegenerate={onRegenerateAnswer}
          onCiteClick={(url) => {
            const match = results.find((r) => r.url === url);
            if (match) setActivePaper(match);
          }}
          onPreviewCitation={(cite) =>
            setActivePaper({
              id: `cite-${cite.url}`,
              title: cite.title,
              url: cite.url,
              displayedUrl: cite.domain,
              snippet: '',
              engine: 'science',
              category: 'science',
            })
          }
        />
      )}

      {loading ? (
        <div className="silk-card silk-card-lg px-5 sm:px-6 py-2 divide-y divide-white/[0.06]">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="py-5 space-y-2.5 animate-pulse">
              <div className="h-4 w-1/2 rounded-full bg-white/15" />
              <div className="h-3.5 w-full rounded-full bg-white/10" />
              <div className="h-3.5 w-4/5 rounded-full bg-white/10" />
            </div>
          ))}
        </div>
      ) : displayedResults.length > 0 ? (
        <>
          <main aria-label="Academic Results" className="silk-card silk-card-lg px-5 sm:px-6 py-1">
            {displayedResults.map((paper, idx) => {
              const sec = inferScienceSection(paper);
              return (
                <article
                  key={paper.id}
                  data-paper-index={idx}
                  onClick={() => setFocusedIndex(idx)}
                  className={`py-5 text-left transition-colors ${
                    idx > 0 ? 'silk-hairline' : ''
                  } ${
                    focusedIndex === idx
                      ? 'bg-white/[0.045] -mx-3 px-3 rounded-2xl ring-1 ring-[var(--accent-primary)]/25'
                      : ''
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-dim)] mb-1.5">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                      <span className="font-semibold text-[var(--accent-warm)]">
                        {paper.engine}
                      </span>
                      {sec !== 'papers' && (
                        <span className="silk-micro">
                          {sec === 'preprints' ? 'Preprint' : 'Dataset'}
                        </span>
                      )}
                      {paper.publishedDate && (
                        <>
                          <span aria-hidden="true" className="text-[var(--ink-faint)]">·</span>
                          <span className="tabular-nums">{paper.publishedDate}</span>
                        </>
                      )}
                      {paper.doi && (
                        <>
                          <span aria-hidden="true" className="text-[var(--ink-faint)]">·</span>
                          <span>DOI: {paper.doi}</span>
                        </>
                      )}
                    </div>
                    {paper.citations !== undefined && (
                      <span className="silk-url tabular-nums text-[var(--ink-faint)]">
                        {paper.citations.toLocaleString()} citations
                      </span>
                    )}
                  </div>

                  <h3 className="text-[1.1875rem] font-semibold text-[var(--ink)] leading-snug">
                    <a
                      href={paper.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:underline"
                    >
                      {paper.title}
                    </a>
                  </h3>

                  {Boolean(paper.authors?.length || paper.journal) && (
                    <div className="mt-1.5 text-[0.8125rem] text-[var(--ink-dim)]">
                      {paper.authors && paper.authors.length > 0 && (
                        <span>{paper.authors.join(', ')}</span>
                      )}
                      {Boolean(paper.authors?.length) && Boolean(paper.journal) && (
                        <span aria-hidden="true"> · </span>
                      )}
                      {paper.journal && <span className="italic">{paper.journal}</span>}
                    </div>
                  )}

                  {paper.tldr && (
                    <div className="mt-2.5 silk-well px-4 py-2.5 text-[0.8125rem] text-[var(--ink-dim)] flex items-start gap-2">
                      <Sparkles className="h-4 w-4 text-[var(--accent-signal)] shrink-0 mt-0.5" />
                      <span>
                        <strong className="font-semibold text-[var(--ink)]">TL;DR:</strong> {paper.tldr}
                      </span>
                    </div>
                  )}

                  <p className="mt-2 text-[0.9375rem] text-[var(--ink-dim)] leading-[1.6] [text-wrap:pretty] line-clamp-3">
                    {paper.snippet}
                  </p>

                  <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-[var(--ink-dim)]">
                    <button
                      onClick={() => setActivePaper(paper)}
                      className="inline-flex items-center gap-1 font-medium text-[var(--ink)] hover:underline"
                    >
                      <BookOpen className="h-3.5 w-3.5" />
                      <span>Read Preview</span>
                    </button>

                    {paper.pdfUrl && (
                      <a
                        href={paper.pdfUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-[var(--ink)] hover:underline"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>PDF</span>
                      </a>
                    )}

                    <button
                      onClick={() => handleCopyCitation(paper)}
                      className="inline-flex items-center gap-1 hover:text-[var(--ink)]"
                    >
                      {copiedId === paper.id ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[var(--accent-signal)]" />
                          <span className="text-[var(--accent-signal)] font-medium">
                            Copied
                          </span>
                        </>
                      ) : (
                        <>
                          <Quote className="h-3.5 w-3.5" />
                          <span>Cite</span>
                        </>
                      )}
                    </button>

                    <button
                      onClick={() => onToggleBookmark(paper)}
                      className={`inline-flex items-center gap-1 hover:text-[var(--ink)] ${
                        isBookmarked(paper.url) ? 'font-medium text-[var(--accent-primary)]' : ''
                      }`}
                    >
                      <Bookmark
                        className={`h-3.5 w-3.5 ${isBookmarked(paper.url) ? 'fill-current' : ''}`}
                      />
                      <span>{isBookmarked(paper.url) ? 'Saved' : 'Save'}</span>
                    </button>

                    <a
                      href={paper.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ml-auto inline-flex items-center gap-1 text-[11px] hover:underline hover:text-[var(--ink)]"
                    >
                      <span>Publisher</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </article>
              );
            })}
          </main>

          {hasMore && (
            <div className="pt-6 pb-2 flex justify-center">
              <button
                type="button"
                onClick={onLoadMore}
                disabled={loadingMore}
                className="silk-ctl silk-ctl-md inline-flex items-center gap-2 text-[var(--ink)] disabled:opacity-60"
              >
                <ChevronDown className="h-3.5 w-3.5" />
                <span>{loadingMore ? 'Loading more papers...' : 'Load More Papers'}</span>
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="silk-card silk-card-lg p-12 text-center text-sm text-[var(--ink-dim)]">
          No scholarly papers found in this filter. Try switching to All Scholarly Works or refining your query.
        </div>
      )}

      {activePaper && (
        <ReaderModeModal
          url={activePaper.url}
          initialTitle={activePaper.title}
          initialSnippet={activePaper.snippet}
          onClose={() => setActivePaper(null)}
          isBookmarked={isBookmarked}
          onToggleBookmark={onToggleBookmark}
        />
      )}
    </div>
  );
}
