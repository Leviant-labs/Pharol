'use client';

import React, { useState } from 'react';
import {
  Search,
  Newspaper,
  Clock,
  Layers,
  ArrowUpRight,
  Bookmark,
  BookOpen,
} from 'lucide-react';
import { NewsAccessFilter, SearchRegion, SearchResult } from '@/lib/search-types';
import {
  classifySourceAccess,
  extractTopicClusters,
  filterNewsByAccess,
} from '@/lib/search-engine';
import { ReaderModeModal } from './ReaderModeModal';
import { SilkTrack } from './SilkTrack';

interface NewsPageViewProps {
  newsItems: SearchResult[];
  loading: boolean;
  query: string;
  onUpdateQuery: (q: string) => void;
  onSearch: (q: string) => void;
  onSelectTopic: (topicQuery: string) => void;
  accessFilter: NewsAccessFilter;
  onChangeAccessFilter: (filter: NewsAccessFilter) => void;
  activeRegion?: SearchRegion;
  isBookmarked: (url: string) => boolean;
  onToggleBookmark: (result: SearchResult) => void;
}

export function NewsPageView({
  newsItems,
  loading,
  query,
  onUpdateQuery,
  onSearch,
  onSelectTopic,
  accessFilter,
  onChangeAccessFilter,
  activeRegion,
  isBookmarked,
  onToggleBookmark,
}: NewsPageViewProps) {
  const filteredNews = filterNewsByAccess(newsItems, accessFilter);
  const freeCount = filterNewsByAccess(newsItems, 'free').length;
  const openWireCount = filterNewsByAccess(newsItems, 'open-wire').length;
  const hiddenSubscriptionCount = Math.max(0, newsItems.length - freeCount);

  const featuredItem = filteredNews[0] || null;
  const streamItems = filteredNews.slice(1);
  const clusters = extractTopicClusters(filteredNews, query).slice(0, 3);

  const [activeTopicFilter, setActiveTopicFilter] = useState<string | null>(null);
  const [activeReaderArticle, setActiveReaderArticle] = useState<SearchResult | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const displayedStream = activeTopicFilter
    ? streamItems.filter(
        (i) =>
          i.title.toLowerCase().includes(activeTopicFilter.toLowerCase()) ||
          i.snippet.toLowerCase().includes(activeTopicFilter.toLowerCase())
      )
    : streamItems;

  const accessOptions: Array<{ id: NewsAccessFilter; label: string; count: number }> = [
    { id: 'free', label: 'Free & Open', count: freeCount },
    { id: 'open-wire', label: 'Open Wire Only', count: openWireCount },
    { id: 'all', label: 'All Sources', count: newsItems.length },
  ];

  return (
    <div className="silk-shell py-7">
      {/* Editorial News Header */}
      <header className="silk-card silk-card-lg p-5 sm:p-7 mb-7">
        <div className="silk-index mb-2">01 / News</div>
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-[var(--ink)] [text-wrap:balance]">
              Direct News Wire
            </h1>
            <p className="mt-1.5 max-w-3xl text-sm text-[var(--ink-dim)]">
              Aggregated across regional &amp; global wires (BBC, NPR, The Guardian, Ars Technica, RTP, Observador, ECO, Notícias ao Minuto), localized Google News RSS, Substack, TinyFish AI search, DuckDuckGo News &amp; Bing News · Direct publisher URLs
            </p>
          </div>
          <div className="silk-url flex items-center gap-2 text-[0.8125rem] text-[var(--ink-dim)] shrink-0 whitespace-nowrap">
            {activeRegion && activeRegion !== 'auto' && (
              <>
                <span className="text-[var(--accent-primary)]">{activeRegion}</span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <span>{filteredNews.length} stories</span>
            {accessFilter !== 'all' && hiddenSubscriptionCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[var(--ink-faint)]">
                  {hiddenSubscriptionCount} subscription gated hidden
                </span>
              </>
            )}
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSearch(query);
          }}
          className="mt-5 flex items-center gap-2.5 max-w-3xl"
        >
          <div className="silk-card silk-dock flex flex-1 items-center gap-2 px-4 py-1.5">
            <Search className="h-4 w-4 shrink-0 text-[var(--ink-dim)]" />
            <input
              type="text"
              value={query}
              onChange={(e) => onUpdateQuery(e.target.value)}
              placeholder="Search breaking stories, publishers, or topics..."
              aria-label="Search news"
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
            Search News
          </button>
        </form>

        {/* Segmented Topic + Access Filter Row */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-[0.8125rem]">
          <div className="min-w-0 max-w-full overflow-x-auto scrollbar-none">
            <SilkTrack role="group" aria-label="Filter by topic">
              <button
                type="button"
                onClick={() => setActiveTopicFilter(null)}
                aria-current={activeTopicFilter === null ? 'true' : undefined}
                className="silk-track-item font-medium"
              >
                All ({filteredNews.length})
              </button>
              {clusters.map((c) => (
                <button
                  key={c.topic}
                  type="button"
                  onClick={() =>
                    setActiveTopicFilter(activeTopicFilter === c.topic ? null : c.topic)
                  }
                  aria-current={activeTopicFilter === c.topic ? 'true' : undefined}
                  className="silk-track-item font-medium"
                >
                  {c.topic} ({c.items.length})
                </button>
              ))}
            </SilkTrack>
          </div>

          <SilkTrack role="group" aria-label="Source access filter" className="shrink-0">
            {accessOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setActiveTopicFilter(null);
                  onChangeAccessFilter(opt.id);
                }}
                aria-current={accessFilter === opt.id ? 'true' : undefined}
                aria-pressed={accessFilter === opt.id}
                className="silk-track-item text-xs font-medium"
              >
                {opt.label} ({opt.count})
              </button>
            ))}
          </SilkTrack>
        </div>
      </header>

      {loading ? (
        <div className="silk-layout py-1">
          <div className="silk-card silk-card-lg h-96 p-6 space-y-4 animate-pulse">
            <div className="h-52 w-full rounded-2xl bg-white/10" />
            <div className="h-6 w-3/4 rounded-full bg-white/15" />
            <div className="h-4 w-5/6 rounded-full bg-white/10" />
          </div>
          <div className="silk-rail">
            <div className="silk-card silk-card-lg h-96 px-5 py-4 divide-y divide-white/[0.07] animate-pulse">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="py-3.5 space-y-2">
                  <div className="h-3 w-1/3 rounded-full bg-white/10" />
                  <div className="h-4 w-5/6 rounded-full bg-white/15" />
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Split Lead + Wire Stream */}
          <div className="silk-layout items-start mb-10">
            {/* Lead Story */}
            <div className="flex flex-col">
              <div className="silk-index mb-2.5">02 / Lead Story</div>

              {featuredItem ? (
                <article className="silk-card silk-card-lg flex-1 p-5 sm:p-6 flex flex-col justify-between text-left">
                  <div>
                    {featuredItem.thumbnail && !failedImages[featuredItem.id] && (
                      <div
                        onClick={() => setActiveReaderArticle(featuredItem)}
                        className="relative aspect-16/9 w-full overflow-hidden rounded-2xl bg-black/40 mb-4 cursor-pointer group"
                      >
                        <img
                          src={featuredItem.thumbnail}
                          alt={featuredItem.title}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedImages((prev) => ({ ...prev, [featuredItem.id]: true }))
                          }
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-102"
                        />
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-dim)] mb-2">
                      <span className="silk-url font-semibold text-[var(--accent-primary)]">
                        {featuredItem.displayedUrl}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{featuredItem.engine}</span>
                      {(featuredItem.accessType || classifySourceAccess(featuredItem.url)) === 'open' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="silk-url text-[11px] text-[var(--accent-signal)]">
                            Open Wire
                          </span>
                        </>
                      )}
                      {(featuredItem.accessType || classifySourceAccess(featuredItem.url)) === 'subscription' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="silk-url text-[11px] text-[var(--accent-warm)]">
                            Subscription
                          </span>
                        </>
                      )}
                      {featuredItem.publishedDate && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            {featuredItem.publishedDate}
                          </span>
                        </>
                      )}
                    </div>

                    <h2 className="text-2xl sm:text-[26px] font-bold tracking-tight text-[var(--ink)] leading-snug [text-wrap:balance]">
                      <button
                        type="button"
                        onClick={() => setActiveReaderArticle(featuredItem)}
                        className="text-left hover:underline"
                      >
                        {featuredItem.title}
                      </button>
                    </h2>

                    <p className="mt-3 text-sm sm:text-[15px] text-[var(--ink-dim)] leading-relaxed">
                      {featuredItem.snippet}
                    </p>
                  </div>

                  <div className="mt-6 pt-4 silk-hairline flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveReaderArticle(featuredItem)}
                        className="silk-ctl silk-ctl-md silk-tint-sapphire text-[var(--ink)] font-medium"
                      >
                        <BookOpen className="h-3.5 w-3.5" />
                        <span>Read Article</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onToggleBookmark(featuredItem)}
                        aria-pressed={isBookmarked(featuredItem.url)}
                        className={`silk-ctl silk-ctl-md text-[var(--ink)] ${
                          isBookmarked(featuredItem.url) ? 'silk-ctl-active silk-tint-amber font-medium' : ''
                        }`}
                      >
                        <Bookmark className="h-3.5 w-3.5" />
                        <span>{isBookmarked(featuredItem.url) ? 'Saved' : 'Save'}</span>
                      </button>
                    </div>

                    <a
                      href={featuredItem.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[var(--ink-dim)] hover:text-[var(--ink)] hover:underline"
                    >
                      <span>Open Original Article</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </article>
              ) : (
                <div className="silk-card silk-card-lg flex-1 p-8 text-center text-xs text-[var(--ink-dim)] flex items-center justify-center">
                  No headline story available.
                </div>
              )}
            </div>

            {/* Wire Stream */}
            <aside className="silk-rail flex flex-col">
              <div className="flex items-center justify-between mb-2.5">
                <div className="silk-index">03 / Latest Wire</div>
                <span className="silk-url text-[11px] text-[var(--ink-faint)] tabular-nums">
                  {displayedStream.length} articles
                </span>
              </div>

              <div className="silk-card silk-card-lg p-3">
                <div
                  className="silk-well max-h-[580px] overflow-y-auto px-3 divide-y divide-white/[0.07]"
                  style={{ scrollbarWidth: 'thin' }}
                  aria-label="Scrollable News List"
                >
                  {displayedStream.length > 0 ? (
                    displayedStream.map((item) => {
                      const hasThumb = Boolean(item.thumbnail) && !failedImages[item.id];
                      return (
                        <div key={item.id} className="py-3.5 text-left group flex items-start gap-3">
                          {hasThumb ? (
                            <button
                              type="button"
                              onClick={() => setActiveReaderArticle(item)}
                              className="h-18 w-18 shrink-0 overflow-hidden rounded-2xl bg-black/40"
                              aria-label={`Read ${item.title}`}
                            >
                              <img
                                src={item.thumbnail}
                                alt=""
                                referrerPolicy="no-referrer"
                                loading="lazy"
                                onError={() =>
                                  setFailedImages((prev) => ({ ...prev, [item.id]: true }))
                                }
                                className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                              />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setActiveReaderArticle(item)}
                              className="h-18 w-18 shrink-0 rounded-2xl bg-white/[0.06] flex items-center justify-center text-[var(--ink-faint)]"
                              aria-label={`Read ${item.title}`}
                            >
                              <Newspaper className="h-5 w-5" />
                            </button>
                          )}

                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5 text-[11px] text-[var(--ink-dim)] mb-1">
                              <span className="silk-url font-semibold text-[var(--accent-primary)] truncate max-w-[140px]">
                                {item.displayedUrl}
                              </span>
                              {(item.accessType || classifySourceAccess(item.url)) === 'open' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="silk-url text-[10px] text-[var(--accent-signal)] shrink-0">
                                    Open
                                  </span>
                                </>
                              )}
                              {(item.accessType || classifySourceAccess(item.url)) === 'subscription' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="silk-url text-[10px] text-[var(--accent-warm)] shrink-0">
                                    Subscription
                                  </span>
                                </>
                              )}
                              {item.publishedDate && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="truncate">{item.publishedDate}</span>
                                </>
                              )}
                            </div>

                            <h3 className="text-xs sm:text-[13px] font-semibold text-[var(--ink)] line-clamp-2 leading-snug">
                              <button
                                type="button"
                                onClick={() => setActiveReaderArticle(item)}
                                className="text-left hover:underline"
                              >
                                {item.title}
                              </button>
                            </h3>

                            <div className="mt-2 flex items-center gap-2 text-[11px] text-[var(--ink-dim)]">
                              <button
                                type="button"
                                onClick={() => setActiveReaderArticle(item)}
                                className="silk-ctl silk-ctl-sm text-[11px] text-[var(--ink)]"
                              >
                                <BookOpen className="h-3 w-3" />
                                <span>Read</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onToggleBookmark(item)}
                                aria-pressed={isBookmarked(item.url)}
                                className={`silk-ctl silk-ctl-sm text-[11px] text-[var(--ink)] ${
                                  isBookmarked(item.url) ? 'silk-ctl-active silk-tint-amber' : ''
                                }`}
                              >
                                {isBookmarked(item.url) ? 'Saved' : 'Save'}
                              </button>
                              <a
                                href={item.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="ml-auto inline-flex items-center gap-0.5 hover:text-[var(--ink)]"
                              >
                                <span>Source</span>
                                <ArrowUpRight className="h-3 w-3" />
                              </a>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="py-12 text-center text-xs text-[var(--ink-faint)]">
                      No additional news items match this filter.
                    </div>
                  )}
                </div>
              </div>
            </aside>
          </div>

          {/* 3-Column Topic Clusters */}
          {clusters.length > 0 && (
            <section className="silk-hairline pt-7 text-left">
              <div className="flex items-end justify-between mb-5">
                <div>
                  <div className="silk-index mb-1">04 / Clusters</div>
                  <div className="flex items-center gap-2">
                    <Layers className="h-4 w-4 text-[var(--ink-dim)]" />
                    <h3 className="text-sm font-semibold text-[var(--ink)]">
                      Topic Threads
                    </h3>
                  </div>
                </div>
                <span className="silk-url text-[11px] text-[var(--ink-faint)]">
                  {clusters.length} key clusters
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {clusters.map((cluster) => (
                  <article
                    key={cluster.topic}
                    className="silk-card silk-card-sm p-5 flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-white/[0.07]">
                        <h3 className="truncate text-xs font-semibold text-[var(--ink)] pr-2">{cluster.topic}</h3>
                        <button
                          type="button"
                          onClick={() => onSearch(`${query ? `${query} ` : ''}${cluster.topic}`)}
                          className="silk-ctl silk-ctl-sm shrink-0 text-[11px] text-[var(--ink)]"
                        >
                          Filter Topic
                        </button>
                      </div>

                      <div className="divide-y divide-white/[0.07]">
                        {cluster.items.slice(0, 6).map((ci) => (
                          <div key={ci.id} className="py-2.5 first:pt-0 last:pb-0 text-left">
                            <button
                              type="button"
                              onClick={() => setActiveReaderArticle(ci)}
                              className="text-left text-xs font-medium text-[var(--ink)] hover:underline line-clamp-2 leading-snug"
                            >
                              {ci.title}
                            </button>
                            <div className="flex items-center gap-1.5 text-[11px] text-[var(--ink-faint)] mt-1">
                              <span className="silk-url truncate max-w-[140px] text-[var(--ink-dim)]">
                                {ci.displayedUrl}
                              </span>
                              <span aria-hidden="true">·</span>
                              <a
                                href={ci.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="hover:text-[var(--ink)]"
                              >
                                Direct
                              </a>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="mt-4 pt-3 silk-hairline text-right">
                      <button
                        type="button"
                        onClick={() => onSelectTopic(cluster.topic)}
                        className="silk-ctl silk-ctl-sm silk-tint-sapphire text-[11px] font-medium text-[var(--ink)]"
                      >
                        Explore {cluster.items.length} stories →
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {activeReaderArticle && (
        <ReaderModeModal
          url={activeReaderArticle.url}
          initialTitle={activeReaderArticle.title}
          initialSnippet={activeReaderArticle.snippet}
          initialThumbnail={activeReaderArticle.thumbnail}
          onClose={() => setActiveReaderArticle(null)}
          isBookmarked={isBookmarked}
          onToggleBookmark={onToggleBookmark}
          onSearchOpenCoverage={(headline) => onSearch(headline)}
        />
      )}
    </div>
  );
}
