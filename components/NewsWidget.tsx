'use client';

import React, { useEffect, useState } from 'react';
import { Newspaper, RefreshCw, ArrowUpRight, BookOpen } from 'lucide-react';
import { NewsAccessFilter, SearchRegion, SearchResult } from '@/lib/search-types';
import { filterNewsByAccess } from '@/lib/search-engine';
import { OpticalGlassPane, OpticalAperture } from './OpticalGlassPane';

interface NewsWidgetProps {
  region?: SearchRegion;
  onSearchQuery: (query: string) => void;
  onReadArticle?: (item: SearchResult) => void;
}

export function NewsWidget({ region = 'auto', onSearchQuery, onReadArticle }: NewsWidgetProps) {
  const [news, setNews] = useState<SearchResult[]>([]);
  const [topic, setTopic] = useState<'TOP' | 'TECHNOLOGY' | 'SCIENCE' | 'BUSINESS'>('TOP');
  const [accessMode, setAccessMode] = useState<NewsAccessFilter>('free');
  const [loading, setLoading] = useState(true);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const buildNewsUrl = (selectedTopic: string) => {
    const lang = typeof navigator !== 'undefined' ? navigator.language || '' : '';
    return `/api/news?topic=${selectedTopic}&region=${encodeURIComponent(region)}&lang=${encodeURIComponent(lang)}`;
  };

  const fetchNews = async (selectedTopic: string) => {
    setLoading(true);
    try {
      const res = await fetch(buildNewsUrl(selectedTopic));
      if (res.ok) {
        const data = await res.json();
        setNews(data.items || []);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    const lang = typeof navigator !== 'undefined' ? navigator.language || '' : '';
    fetch(`/api/news?topic=${topic}&region=${encodeURIComponent(region)}&lang=${encodeURIComponent(lang)}`)
      .then((res) => res.json())
      .then((data) => {
        if (active) {
          setNews(data.items || []);
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [topic, region]);

  const topics: Array<{ id: 'TOP' | 'TECHNOLOGY' | 'SCIENCE' | 'BUSINESS'; label: string }> = [
    { id: 'TOP', label: 'Top' },
    { id: 'TECHNOLOGY', label: 'Tech' },
    { id: 'SCIENCE', label: 'Science' },
    { id: 'BUSINESS', label: 'Business' },
  ];

  const filteredNews = filterNewsByAccess(news, accessMode);
  const leadHeadline = filteredNews[0];
  const secondaryHeadlines = filteredNews.slice(1, 4);

  return (
    <OpticalGlassPane className="h-full p-6 transition-colors" contentClassName="h-full flex flex-col">
      <div className="pb-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            <Newspaper className="h-4 w-4 text-neutral-500 dark:text-neutral-400" />
            <span>Headlines</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                setAccessMode((prev) =>
                  prev === 'free' ? 'open-wire' : prev === 'open-wire' ? 'all' : 'free'
                )
              }
              title="Cycle source filter: Free (no paywalls) / Open Wire Only / All"
              className="squircle-xs pharol-glass-chip px-2.5 py-1 text-xs font-mono text-neutral-700 hover:text-neutral-950 dark:text-neutral-200 dark:hover:text-white"
            >
              {accessMode === 'open-wire' ? 'Wire' : accessMode === 'free' ? 'Free' : 'All'}
            </button>
            <button
              onClick={() => fetchNews(topic)}
              className="text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200 p-1"
              aria-label="Refresh headlines"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {topics.map((t) => (
            <button
              key={t.id}
              onClick={() => setTopic(t.id)}
              className={`squircle-xs px-3 py-1 text-[0.8125rem] font-medium transition-colors whitespace-nowrap ${
                topic === t.id
                  ? 'optical-nav-pill-active text-neutral-950 dark:text-white'
                  : 'text-neutral-600 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 space-y-3.5">
        {loading && news.length === 0 ? (
          <OpticalAperture density="text" className="py-10 text-center text-sm text-neutral-400">
            Loading headlines...
          </OpticalAperture>
        ) : leadHeadline ? (
          <>
            {/* Carved optical aperture for the lead headline */}
            <OpticalAperture density="text" className="p-4">
              {(() => {
                const item = leadHeadline;
                const hasThumb = Boolean(item.thumbnail) && !failedImages[item.id];
                return (
                  <div className="group text-left flex items-start gap-3">
                    {hasThumb ? (
                      <img
                        src={item.thumbnail}
                        alt=""
                        referrerPolicy="no-referrer"
                        onError={() => setFailedImages((prev) => ({ ...prev, [item.id]: true }))}
                        className="h-14 w-14 shrink-0 rounded-xl object-cover border border-neutral-200/70 dark:border-white/10 bg-neutral-100 dark:bg-[#040507] mt-0.5"
                      />
                    ) : (
                      <div className="h-14 w-14 shrink-0 rounded-xl border border-neutral-200/70 dark:border-white/10 bg-neutral-100 dark:bg-white/[0.04] flex items-center justify-center text-neutral-400 mt-0.5">
                        <Newspaper className="h-5 w-5" />
                      </div>
                    )}

                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-1.5">
                        {onReadArticle ? (
                          <button
                            type="button"
                            onClick={() => onReadArticle(item)}
                            className="text-left text-[0.9375rem] font-semibold text-neutral-900 hover:underline dark:text-[#eef3f8] line-clamp-2 leading-snug"
                          >
                            {item.title}
                          </button>
                        ) : (
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[0.9375rem] font-semibold text-neutral-900 hover:underline dark:text-[#eef3f8] line-clamp-2 leading-snug"
                          >
                            {item.title}
                          </a>
                        )}
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100 text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200 transition-opacity shrink-0"
                          aria-label={`Open ${item.title} directly`}
                        >
                          <ArrowUpRight className="h-4 w-4" />
                        </a>
                      </div>

                      <div className="flex items-center gap-2 mt-2 text-xs text-neutral-500 dark:text-neutral-400">
                        <span className="truncate max-w-[140px] font-medium">{item.displayedUrl}</span>
                        {item.publishedDate && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{item.publishedDate}</span>
                          </>
                        )}
                        {onReadArticle && (
                          <button
                            type="button"
                            onClick={() => onReadArticle(item)}
                            className="ml-auto inline-flex items-center gap-1 font-medium text-neutral-700 hover:text-neutral-950 dark:text-sky-300/90 dark:hover:text-sky-200 shrink-0"
                          >
                            <BookOpen className="h-3.5 w-3.5" />
                            <span>Read</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </OpticalAperture>

            {/* Clean borderless list rows separated by whitespace */}
            {secondaryHeadlines.length > 0 && (
              <div className="space-y-1.5">
                {secondaryHeadlines.map((item) => (
                  <div
                    key={item.id}
                    className="group rounded-xl px-3 py-2.5 -mx-3 text-left transition-colors hover:bg-neutral-900/[0.04] dark:hover:bg-white/[0.04]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      {onReadArticle ? (
                        <button
                          type="button"
                          onClick={() => onReadArticle(item)}
                          className="text-left text-sm font-medium text-neutral-800 hover:text-neutral-950 dark:text-neutral-100 dark:hover:text-white line-clamp-2 leading-snug"
                        >
                          {item.title}
                        </button>
                      ) : (
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sm font-medium text-neutral-800 hover:text-neutral-950 dark:text-neutral-100 dark:hover:text-white line-clamp-2 leading-snug"
                        >
                          {item.title}
                        </a>
                      )}
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100 text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200 transition-opacity shrink-0"
                        aria-label={`Open ${item.title} directly`}
                      >
                        <ArrowUpRight className="h-4 w-4" />
                      </a>
                    </div>
                    <div className="flex items-center gap-2 mt-1.5 text-xs text-neutral-500 dark:text-neutral-400">
                      <span className="truncate max-w-[160px]">{item.displayedUrl}</span>
                      {item.publishedDate && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{item.publishedDate}</span>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <OpticalAperture density="text" className="py-8 text-center text-sm text-neutral-400">
            No headlines available.{' '}
            <button onClick={() => onSearchQuery('world news')} className="underline">
              Search news
            </button>
          </OpticalAperture>
        )}
      </div>
    </OpticalGlassPane>
  );
}
