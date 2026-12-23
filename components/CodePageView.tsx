'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  GitFork,
  Star,
  ExternalLink,
  Bookmark,
  Share2,
  Check,
  BookOpen,
  ChevronDown,
  Package,
  Copy,
  FileCode2,
  Terminal,
} from 'lucide-react';
import { CodeSection, SearchResult } from '@/lib/search-types';
import { ReaderModeModal } from './ReaderModeModal';
import { SilkTrack } from './SilkTrack';

interface CodePageViewProps {
  results: SearchResult[];
  sectionHint?: string;
  loading: boolean;
  query: string;
  onUpdateQuery: (q: string) => void;
  onSearch: (q: string) => void;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  isBookmarked: (url: string) => boolean;
  onToggleBookmark: (result: SearchResult) => void;
}

export function CodePageView({
  results,
  sectionHint,
  loading,
  query,
  onUpdateQuery,
  onSearch,
  hasMore,
  loadingMore,
  onLoadMore,
  isBookmarked,
  onToggleBookmark,
}: CodePageViewProps) {
  const contextKey = `${query}::${sectionHint || ''}`;
  const defaultSection: CodeSection =
    sectionHint === 'docs' ||
    sectionHint === 'wikis' ||
    sectionHint === 'repos' ||
    sectionHint === 'packages' ||
    sectionHint === 'qa'
      ? sectionHint
      : 'all';
  const [sectionOverride, setSectionOverride] = useState<{
    key: string;
    value: CodeSection;
  } | null>(null);
  const section =
    sectionOverride?.key === contextKey ? sectionOverride.value : defaultSection;
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [activeCodeItem, setActiveCodeItem] = useState<SearchResult | null>(null);
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const inferCodeSection = (item: SearchResult): Exclude<CodeSection, 'all'> => {
    if (item.codeSection) return item.codeSection;
    const eng = item.engine.toLowerCase();
    if (
      eng.includes('context7') ||
      eng.includes('gitmcp') ||
      eng.includes('mdn') ||
      eng.includes('parallel') ||
      eng.includes('exa') ||
      eng.includes('keenable')
    ) {
      return 'docs';
    }
    if (eng.includes('deepwiki') || eng.includes('code-wiki') || eng.includes('opendeepwiki')) {
      return 'wikis';
    }
    if (eng.includes('npm') || eng.includes('crates') || eng.includes('pypi')) {
      return 'packages';
    }
    if (eng.includes('stackoverflow') || eng.includes('hackernews')) {
      return 'qa';
    }
    return 'repos';
  };

  const displayedResults =
    section === 'all'
      ? results
      : results.filter((r) => inferCodeSection(r) === section);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;

      if (activeCodeItem) return;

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
            .querySelector(`[data-code-index="${next}"]`)
            ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          return next;
        });
      } else if (e.key === 'k' || e.key === 'ArrowUp') {
        e.preventDefault();
        setFocusedIndex((prev) => {
          const next = prev > 0 ? prev - 1 : displayedResults.length - 1;
          document
            .querySelector(`[data-code-index="${next}"]`)
            ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          return next;
        });
      } else if (e.key === 'r' && focusedIndex >= 0 && displayedResults[focusedIndex]) {
        e.preventDefault();
        setActiveCodeItem(displayedResults[focusedIndex]);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [displayedResults, focusedIndex, activeCodeItem]);

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const sections: Array<{ id: CodeSection; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'docs', label: 'Docs & MCP' },
    { id: 'wikis', label: 'Repo Wikis' },
    { id: 'repos', label: 'Repositories' },
    { id: 'packages', label: 'Packages' },
    { id: 'qa', label: 'Q&A & Discussions' },
  ];

  const sectionBadgeLabel: Record<Exclude<CodeSection, 'all'>, string> = {
    docs: 'Docs & MCP',
    wikis: 'Repo Wiki',
    repos: 'Repository',
    packages: 'Package',
    qa: 'Q&A',
  };

  return (
    <div className="silk-shell py-7">
      <div className="mb-7 space-y-3">
        <div className="silk-index">01 / Code</div>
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
              placeholder="Search GitHub, grep.app, Parallel, Exa, Context7, DeepWiki, npm/PyPI/Crates..."
              aria-label="Search code"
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
            Search Code
          </button>
        </form>

        <SilkTrack
          className="max-w-full overflow-x-auto"
          role="tablist"
          aria-label="Code result section"
        >
          {sections.map((f) => {
            const count =
              f.id === 'all'
                ? results.length
                : results.filter((r) => inferCodeSection(r) === f.id).length;
            return (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={section === f.id ? 'true' : 'false'}
                onClick={() => setSectionOverride({ key: contextKey, value: f.id })}
                className="silk-track-item"
              >
                {f.label} {results.length > 0 ? `(${count})` : ''}
              </button>
            );
          })}
        </SilkTrack>
      </div>

      {loading ? (
        <div className="silk-card silk-card-lg px-5 sm:px-6 py-2 divide-y divide-white/[0.06]">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="py-5 space-y-2.5 animate-pulse">
              <div className="h-4 w-1/3 rounded-full bg-white/15" />
              <div className="h-3.5 w-full rounded-full bg-white/10" />
            </div>
          ))}
        </div>
      ) : displayedResults.length > 0 ? (
        <>
          <div className="silk-card silk-card-lg px-4 sm:px-6 py-3">
            <div className="space-y-1">
            {displayedResults.map((item, idx) => {
              const sec = inferCodeSection(item);
              const isSO = item.engine.includes('stackoverflow');
              const isGH = item.engine.includes('github');
              return (
                <article
                  key={item.id}
                  data-code-index={idx}
                  onClick={() => setFocusedIndex(idx)}
                  className={`rounded-2xl px-3.5 py-4 text-left transition-colors ${
                    focusedIndex === idx
                      ? 'bg-white/[0.06] ring-1 ring-[var(--accent-primary)]/30'
                      : 'hover:bg-white/[0.035]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-[var(--ink-dim)] mb-1">
                    <span className="silk-url truncate text-[var(--accent-primary)]">{item.displayedUrl}</span>
                    <div className="flex items-center gap-2 text-[11px] shrink-0">
                      <span className="silk-micro">
                        {sectionBadgeLabel[sec]}
                      </span>
                      <span className="font-mono">{item.engine}</span>
                      {item.publishedDate && (
                        <>
                          <span aria-hidden="true" className="text-[var(--ink-faint)]">·</span>
                          <span>{item.publishedDate}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <h3 className="text-[1.1875rem] font-semibold text-[var(--ink)] leading-snug">
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:underline"
                    >
                      {item.title}
                    </a>
                  </h3>

                  <p className="mt-1.5 text-[0.9375rem] text-[var(--ink-dim)] leading-[1.6] [text-wrap:pretty]">
                    {item.snippet}
                  </p>

                  {/* Package install command control */}
                  {item.installCommand && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleCopy(item.installCommand!, `pkg-${item.id}`)}
                        className="silk-ctl silk-ctl-sm max-w-full font-mono text-xs text-[var(--ink)]"
                      >
                        <Package className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
                        <span className="break-all text-left">{item.installCommand}</span>
                        {copiedId === `pkg-${item.id}` ? (
                          <Check className="h-3 w-3 shrink-0 text-[var(--accent-signal)]" />
                        ) : (
                          <Copy className="h-3 w-3 shrink-0 text-[var(--ink-dim)]" />
                        )}
                      </button>
                      {item.version && (
                        <span className="silk-url text-[11px] text-[var(--ink-faint)]">
                          v{item.version}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Quick Repo Wiki & MCP Companion Actions */}
                  {(item.wikiUrls || item.mcpUrl) && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                      {item.wikiUrls?.deepwiki && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setActiveCodeItem({
                                ...item,
                                title: `${item.title} — DeepWiki`,
                                url: item.wikiUrls!.deepwiki!,
                              })
                            }
                            className="silk-ctl silk-ctl-sm silk-tint-sapphire inline-flex items-center gap-1 font-medium text-[11px] text-[var(--ink)]"
                          >
                            <FileCode2 className="h-3 w-3 text-[var(--accent-primary)]" />
                            <span>DeepWiki Preview</span>
                          </button>
                          <a
                            href={item.wikiUrls.deepwiki}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="silk-ctl silk-ctl-sm inline-flex items-center gap-1 text-[11px] text-[var(--ink-dim)] hover:text-[var(--ink)]"
                          >
                            <span>DeepWiki</span>
                            <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        </>
                      )}

                      {item.wikiUrls?.googleCodeWiki && (
                        <a
                          href={item.wikiUrls.googleCodeWiki}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="silk-ctl silk-ctl-sm inline-flex items-center gap-1 text-[11px] text-[var(--ink-dim)] hover:text-[var(--ink)]"
                        >
                          <span>Google Code Wiki</span>
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      )}

                      {item.wikiUrls?.openDeepWiki && (
                        <a
                          href={item.wikiUrls.openDeepWiki}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="silk-ctl silk-ctl-sm silk-tint-jade inline-flex items-center gap-1 text-[11px] text-[var(--ink)]"
                        >
                          <span>OpenDeepWiki</span>
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      )}

                      {item.mcpUrl && (
                        <button
                          type="button"
                          onClick={() => handleCopy(item.mcpUrl!, `mcp-${item.id}`)}
                          className="silk-ctl silk-ctl-sm inline-flex items-center gap-1 font-mono text-[11px] text-[var(--ink-dim)] hover:text-[var(--ink)]"
                          title={`Copy GitMCP endpoint: ${item.mcpUrl}`}
                        >
                          {copiedId === `mcp-${item.id}` ? (
                            <>
                              <Check className="h-3 w-3 text-[var(--accent-signal)]" />
                              <span className="text-[var(--accent-signal)]">
                                Copied GitMCP
                              </span>
                            </>
                          ) : (
                            <>
                              <Terminal className="h-3 w-3 text-[var(--accent-primary)]" />
                              <span>Copy GitMCP</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-[var(--ink-dim)]">
                    {isGH && (
                      <div className="flex items-center gap-3 font-mono text-[11px]">
                        {item.stars !== undefined && (
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Star className="h-3.5 w-3.5" />
                            {item.stars.toLocaleString()}
                          </span>
                        )}
                        {item.forks !== undefined && (
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <GitFork className="h-3.5 w-3.5" />
                            {item.forks.toLocaleString()}
                          </span>
                        )}
                        {item.language && <span>{item.language}</span>}
                        {item.license && <span>{item.license}</span>}
                      </div>
                    )}

                    {isSO && item.tags && item.tags.length > 0 && (
                      <span className="font-mono text-[11px] text-[var(--ink-faint)]">
                        {item.tags.slice(0, 4).join(' · ')}
                      </span>
                    )}

                    <div className="ml-auto flex flex-wrap items-center gap-3">
                      <button
                        onClick={() => setActiveCodeItem(item)}
                        className="inline-flex items-center gap-1 font-medium text-[var(--ink)] hover:underline"
                      >
                        <BookOpen className="h-3.5 w-3.5" />
                        <span>Preview</span>
                      </button>

                      <button
                        onClick={() => onToggleBookmark(item)}
                        className={`inline-flex items-center gap-1 hover:text-[var(--ink)] ${
                          isBookmarked(item.url) ? 'font-medium text-[var(--accent-primary)]' : ''
                        }`}
                      >
                        <Bookmark
                          className={`h-3.5 w-3.5 ${isBookmarked(item.url) ? 'fill-current' : ''}`}
                        />
                        <span>{isBookmarked(item.url) ? 'Saved' : 'Save'}</span>
                      </button>

                      <button
                        onClick={() => handleCopy(item.url, item.id)}
                        className="inline-flex items-center gap-1 hover:text-[var(--ink)]"
                      >
                        {copiedId === item.id ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-[var(--accent-signal)]" />
                            <span className="text-[var(--accent-signal)]">Copied</span>
                          </>
                        ) : (
                          <>
                            <Share2 className="h-3.5 w-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>

                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] hover:underline hover:text-[var(--ink)]"
                      >
                        <span>Open</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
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
                className="silk-ctl silk-ctl-md inline-flex items-center gap-2 text-[var(--ink)] disabled:opacity-60"
              >
                <ChevronDown className="h-3.5 w-3.5" />
                <span>{loadingMore ? 'Loading more results...' : 'Load More Code Results'}</span>
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="silk-card silk-card-lg p-12 text-center text-sm text-[var(--ink-dim)]">
          No results in this code section. Switch to All or broaden your query.
        </div>
      )}

      {activeCodeItem && (
        <ReaderModeModal
          url={activeCodeItem.url}
          initialTitle={activeCodeItem.title}
          initialSnippet={activeCodeItem.snippet}
          onClose={() => setActiveCodeItem(null)}
          isBookmarked={isBookmarked}
          onToggleBookmark={onToggleBookmark}
        />
      )}
    </div>
  );
}
