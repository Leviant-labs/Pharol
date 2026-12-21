'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Search, X, ArrowRight } from 'lucide-react';
import { SearchCategory, LocalHistoryItem, SavedBookmark, SearchResult, SearchRegion } from '@/lib/search-types';
import { WeatherWidget } from './WeatherWidget';
import { NewsWidget } from './NewsWidget';
import { LocalHistoryWidget } from './LocalHistoryWidget';
import { ReaderModeModal } from './ReaderModeModal';

interface LandingHeroProps {
  query: string;
  onUpdateQuery: (q: string) => void;
  onSearch: (q: string, category?: SearchCategory) => void;
  category: SearchCategory;
  region: SearchRegion;
  onSelectCategory: (cat: SearchCategory) => void;
  history: LocalHistoryItem[];
  bookmarks: SavedBookmark[];
  onRemoveHistory: (id: string) => void;
  onClearHistory: () => void;
  isBookmarked: (url: string) => boolean;
  onToggleBookmark: (result: SearchResult) => void;
}

export function LandingHero({
  query,
  onUpdateQuery,
  onSearch,
  category,
  region,
  history,
  bookmarks,
  onRemoveHistory,
  onClearHistory,
  isBookmarked,
  onToggleBookmark,
}: LandingHeroProps) {
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [activeReaderItem, setActiveReaderItem] = useState<SearchResult | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Focus search input on '/' shortcut
  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, []);

  useEffect(() => {
    const trimmed = query?.trim() || '';
    const withoutBang = trimmed
      .replace(/(?:^|\s)![a-zA-Z0-9]+(?=\s|$)/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (withoutBang.length < 2 || /^![a-zA-Z0-9]*$/i.test(trimmed)) {
      const clearTimer = setTimeout(() => {
        setShowSuggestions(false);
        setSuggestions([]);
      }, 0);
      return () => clearTimeout(clearTimer);
    }

    let active = true;
    const timer = setTimeout(async () => {
      try {
        const lang = typeof navigator !== 'undefined' ? navigator.language || '' : '';
        const res = await fetch(
          `/api/suggest?q=${encodeURIComponent(withoutBang)}&region=${encodeURIComponent(region)}&lang=${encodeURIComponent(lang)}`
        );
        if (res.ok && active) {
          const data = await res.json();
          setSuggestions(data.suggestions || []);
          setShowSuggestions(true);
        }
      } catch {
        // ignore
      }
    }, 180);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, region]);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setShowSuggestions(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showSuggestions || suggestions.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev < suggestions.length - 1 ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev > 0 ? prev - 1 : suggestions.length - 1));
    } else if (e.key === 'Enter') {
      if (selectedIndex >= 0 && selectedIndex < suggestions.length) {
        e.preventDefault();
        const selected = suggestions[selectedIndex];
        onUpdateQuery(selected);
        setShowSuggestions(false);
        onSearch(selected, category);
      }
    } else if (e.key === 'Escape') {
      setShowSuggestions(false);
    }
  };

  const quickOperators = [
    { label: 'site:github.com', append: 'site:github.com' },
    { label: 'filetype:pdf', append: 'filetype:pdf' },
    { label: '"exact phrase"', append: '""' },
    { label: '-exclude', append: '-' },
  ];

  return (
    <div className="mx-auto max-w-7xl px-5 pt-14 pb-20 sm:px-8 sm:pt-24">
      {/* Centered Architectural Search Hero */}
      <div className="mx-auto max-w-3xl text-center">
        <h1 className="text-[clamp(3rem,2.2rem+2.6vw,4.75rem)] leading-[1.04] font-bold tracking-[-0.035em] text-neutral-950 dark:text-white [text-wrap:balance]">
          Pharol
        </h1>
        <p className="mt-4 text-base sm:text-[1.0625rem] leading-[1.5] text-neutral-600 dark:text-neutral-300/90 [text-wrap:pretty]">
          Private metasearch · Keyless multi-engine ranking · Zero server retention
        </p>

        {/* Search Input */}
        <div ref={containerRef} className="relative mt-9 sm:mt-10">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setShowSuggestions(false);
              onSearch(query, category);
            }}
            className="flex items-center"
          >
            <div className="relative w-full">
              <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-4 text-neutral-400">
                <Search className="h-4.5 w-4.5" />
              </div>
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => {
                  onUpdateQuery(e.target.value);
                  setSelectedIndex(-1);
                }}
                onFocus={() => {
                  if (suggestions.length > 0) setShowSuggestions(true);
                }}
                onKeyDown={handleKeyDown}
                placeholder={`Search ${category === 'all' ? 'the web, papers, code, news' : category}...`}
                aria-label="Search query"
                className="w-full squircle-lg pharol-liquid-dock py-2.5 sm:py-3 pl-11 pr-32 text-[0.9375rem] sm:text-base text-neutral-900 placeholder:text-neutral-400 focus:border-sky-400/35 focus:outline-none focus:ring-2 focus:ring-sky-400/15 dark:text-[#eef3f8] dark:placeholder:text-neutral-400 dark:focus:border-sky-300/25 dark:focus:ring-sky-400/15 transition-all"
                autoFocus
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    onUpdateQuery('');
                    setSuggestions([]);
                  }}
                  className="absolute inset-y-0 right-28 flex items-center pr-2 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
                  aria-label="Clear input"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
              <button
                type="submit"
                className="absolute inset-y-1 right-1 flex items-center gap-1.5 squircle-md pharol-liquid-btn px-4 sm:px-5 text-[0.8125rem] sm:text-sm font-medium"
              >
                <span>Search</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </form>

          {showSuggestions && suggestions.length > 0 && (
            <div className="absolute left-0 right-0 top-full z-30 mt-2.5 overflow-hidden squircle-xl pharol-reader-glass pharol-liquid-iridescent text-left">
              {suggestions.map((item, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    onUpdateQuery(item);
                    setShowSuggestions(false);
                    onSearch(item, category);
                  }}
                  className={`w-full flex items-center gap-3 px-5 py-3 text-[0.9375rem] text-left transition-colors ${
                    idx === selectedIndex
                      ? 'bg-neutral-900/10 text-neutral-950 dark:bg-white/10 dark:text-white'
                      : 'text-neutral-700 hover:bg-neutral-900/5 dark:text-neutral-300 dark:hover:bg-white/5'
                  }`}
                >
                  <Search className="h-4 w-4 text-neutral-400 shrink-0" />
                  <span className="truncate">{item}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Clean inline operator & !bang shortcuts */}
        <div className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[0.8125rem] text-neutral-500 dark:text-neutral-400">
          <span>Operators:</span>
          {quickOperators.map((op) => (
            <button
              key={op.label}
              type="button"
              onClick={() => {
                const clean = query.trim() ? `${query.trim()} ${op.append}` : op.append;
                setShowSuggestions(false);
                onUpdateQuery(clean);
                inputRef.current?.focus();
              }}
              className="font-mono text-[0.8125rem] text-neutral-600 hover:text-neutral-950 hover:underline dark:text-neutral-300/85 dark:hover:text-white transition-colors"
            >
              {op.label}
            </button>
          ))}
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-center gap-x-3.5 gap-y-2 text-[0.8125rem] text-neutral-500 dark:text-neutral-400">
          <span>!Bangs:</span>
          {[
            { bang: '!gh', title: 'GitHub repositories' },
            { bang: '!docs', title: 'Context7, Exa Code, GitMCP & MDN docs' },
            { bang: '!deepwiki', title: 'DeepWiki & Google Code Wiki architecture' },
            { bang: '!pkg', title: 'npm, Crates.io & PyPI packages' },
            { bang: '!so', title: 'Stack Overflow Q&A' },
            { bang: '!arxiv', title: 'arXiv preprints' },
            { bang: '!paper', title: 'All scholarly repositories' },
            { bang: '!dataset', title: 'Open datasets & DOIs' },
            { bang: '!news', title: 'Direct news wire' },
            { bang: '!img', title: 'Openverse & Wikimedia images' },
            { bang: '!wiki', title: 'Wikipedia encyclopedia' },
          ].map((b) => (
            <button
              key={b.bang}
              type="button"
              title={`Insert ${b.bang} (${b.title}) into search bar`}
              onClick={() => {
                const stripped = query
                  .replace(/(?:^|\s)![a-zA-Z0-9]+(?=\s|$)/gi, ' ')
                  .replace(/\s+/g, ' ')
                  .trim();
                const already = new RegExp(`(?:^|\\s)${b.bang}(?=\\s|$)`, 'i').test(query);
                setShowSuggestions(false);
                onUpdateQuery(already ? stripped : stripped ? `${stripped} ${b.bang}` : `${b.bang} `);
                inputRef.current?.focus();
              }}
              className={`font-mono text-[0.8125rem] transition-colors hover:underline ${
                new RegExp(`(?:^|\\s)${b.bang}(?=\\s|$)`, 'i').test(query)
                  ? 'font-semibold text-neutral-950 dark:text-white underline'
                  : 'text-neutral-600 hover:text-neutral-950 dark:text-neutral-300/85 dark:hover:text-white'
              }`}
            >
              {b.bang}
            </button>
          ))}
        </div>
      </div>

      {/* Local Briefing Strip — floats directly in Layer 0 negative space without a divider bar */}
      <div className="mt-20 sm:mt-24 pt-2">
        <div className="flex items-center justify-between mb-6 px-1 text-sm text-neutral-500 dark:text-neutral-400">
          <span className="font-semibold text-neutral-800 dark:text-neutral-100">
            Local Briefing
          </span>
          <span className="text-[0.8125rem]">Stored strictly in browser cache</span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-3 flex flex-col">
            <WeatherWidget region={region} />
          </div>
          <div className="lg:col-span-5 flex flex-col">
            <NewsWidget
              region={region}
              onSearchQuery={(q) => onSearch(q, 'news')}
              onReadArticle={(item) => setActiveReaderItem(item)}
            />
          </div>
          <div className="lg:col-span-4 flex flex-col">
            <LocalHistoryWidget
              history={history}
              bookmarks={bookmarks}
              onSelectQuery={(q) => onSearch(q, category)}
              onRemoveHistory={onRemoveHistory}
              onClearHistory={onClearHistory}
            />
          </div>
        </div>
      </div>

      {activeReaderItem && (
        <ReaderModeModal
          url={activeReaderItem.url}
          initialTitle={activeReaderItem.title}
          initialSnippet={activeReaderItem.snippet}
          initialThumbnail={activeReaderItem.thumbnail}
          onClose={() => setActiveReaderItem(null)}
          isBookmarked={isBookmarked}
          onToggleBookmark={onToggleBookmark}
          onSearchOpenCoverage={(headline) => onSearch(headline, 'news')}
        />
      )}
    </div>
  );
}
