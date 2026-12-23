'use client';

import React, { useEffect, useState } from 'react';
import { Newspaper, RefreshCw, ArrowUpRight, BookOpen } from 'lucide-react';
import { NewsAccessFilter, SearchRegion, SearchResult } from '@/lib/search-types';
import { filterNewsByAccess } from '@/lib/search-engine';
import { SilkTrack } from './SilkTrack';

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

  const titleCls = 'text-left font-semibold text-[var(--ink)] hover:underline line-clamp-2 leading-snug';
  const iconLink = 'silk-ctl silk-ctl-icon !h-8 !w-8 shrink-0 text-[var(--ink-dim)] opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity';

  return (
    <section className="silk-card silk-card-lg h-full p-6 flex flex-col">
      <div className="pb-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Newspaper className="h-4 w-4 text-[var(--ink-dim)]" />
            <span className="silk-index">02 / Headlines</span>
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
              className="silk-ctl silk-ctl-sm font-mono text-[var(--ink)]"
            >
              {accessMode === 'open-wire' ? 'Wire' : accessMode === 'free' ? 'Free' : 'All'}
            </button>
            <button
              onClick={() => fetchNews(topic)}
              className="silk-ctl silk-ctl-icon text-[var(--ink-dim)]"
              aria-label="Refresh headlines"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <SilkTrack className="max-w-full overflow-x-auto" role="tablist" aria-label="Headline topic">
          {topics.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={topic === t.id ? 'true' : 'false'}
              onClick={() => setTopic(t.id)}
              className="silk-track-item"
            >
              {t.label}
            </button>
          ))}
        </SilkTrack>
      </div>

      <div className="flex-1 space-y-3.5">
        {loading && news.length === 0 ? (
          <div className="silk-well py-10 text-center text-sm text-[var(--ink-dim)]">
            Loading headlines...
          </div>
        ) : leadHeadline ? (
          <>
            <div className="silk-well p-4">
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
                        className="h-14 w-14 shrink-0 rounded-2xl object-cover mt-0.5"
                      />
                    ) : (
                      <div className="silk-well h-14 w-14 shrink-0 !rounded-2xl flex items-center justify-center text-[var(--ink-faint)] mt-0.5">
                        <Newspaper className="h-5 w-5" />
                      </div>
                    )}

                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-1.5">
                        {onReadArticle ? (
                          <button
                            type="button"
                            onClick={() => onReadArticle(item)}
                            className={`${titleCls} text-[0.9375rem]`}
                          >
                            {item.title}
                          </button>
                        ) : (
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`${titleCls} text-[0.9375rem]`}
                          >
                            {item.title}
                          </a>
                        )}
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={iconLink}
                          aria-label={`Open ${item.title} directly`}
                        >
                          <ArrowUpRight className="h-4 w-4" />
                        </a>
                      </div>

                      <div className="flex items-center gap-3 mt-2 text-xs text-[var(--ink-dim)]">
                        <span className="silk-url truncate max-w-[140px] text-[var(--accent-primary)]">{item.displayedUrl}</span>
                        {item.publishedDate && (
                          <span className="silk-url truncate text-[var(--ink-dim)]">{item.publishedDate}</span>
                        )}
                        {onReadArticle && (
                          <button
                            type="button"
                            onClick={() => onReadArticle(item)}
                            className="ml-auto inline-flex items-center gap-1 font-medium text-[var(--accent-primary)] hover:text-[var(--accent-primary)] shrink-0"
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
            </div>

            {secondaryHeadlines.length > 0 && (
              <div>
                {secondaryHeadlines.map((item, idx) => (
                  <div
                    key={item.id}
                    className={`group px-2 py-3 text-left ${idx > 0 ? 'silk-hairline' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      {onReadArticle ? (
                        <button
                          type="button"
                          onClick={() => onReadArticle(item)}
                          className={`${titleCls} text-sm font-medium`}
                        >
                          {item.title}
                        </button>
                      ) : (
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`${titleCls} text-sm font-medium`}
                        >
                          {item.title}
                        </a>
                      )}
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={iconLink}
                        aria-label={`Open ${item.title} directly`}
                      >
                        <ArrowUpRight className="h-4 w-4" />
                      </a>
                    </div>
                    <div className="flex items-center gap-3 mt-1.5 text-xs">
                      <span className="silk-url truncate max-w-[160px] text-[var(--accent-primary)]">{item.displayedUrl}</span>
                      {item.publishedDate && (
                        <span className="silk-url truncate text-[var(--ink-dim)]">{item.publishedDate}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="silk-well py-8 text-center text-sm text-[var(--ink-dim)]">
            No headlines available.{' '}
            <button onClick={() => onSearchQuery('world news')} className="underline text-[var(--ink)]">
              Search news
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
