'use client';

import React, { useState } from 'react';
import { Search, Play, ExternalLink, X, Film, Eye } from 'lucide-react';
import { SearchResult } from '@/lib/search-types';

interface VideosPageViewProps {
  videos: SearchResult[];
  loading: boolean;
  query: string;
  onUpdateQuery: (q: string) => void;
  onSearch: (q: string) => void;
}

export function VideosPageView({
  videos,
  loading,
  query,
  onUpdateQuery,
  onSearch,
}: VideosPageViewProps) {
  const [activeEmbed, setActiveEmbed] = useState<SearchResult | null>(null);
  const [failedThumbs, setFailedThumbs] = useState<Record<string, boolean>>({});

  return (
    <div className="silk-shell py-7">
      <div className="mb-7 space-y-3">
        <div className="silk-index">01 / Videos</div>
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
              type="text"
              value={query}
              onChange={(e) => onUpdateQuery(e.target.value)}
              placeholder="Search privacy-enhanced YouTube embeds & Internet Archive videos..."
              aria-label="Search videos"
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
            Search Videos
          </button>
        </form>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 py-4">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="silk-card silk-card-lg p-4 space-y-3 animate-pulse">
              <div className="aspect-video rounded-2xl bg-white/10" />
              <div className="h-4 w-3/4 rounded-full bg-white/10" />
              <div className="h-3 w-1/2 rounded-full bg-white/10" />
            </div>
          ))}
        </div>
      ) : videos.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {videos.map((vid) => {
            const hasThumb = Boolean(vid.thumbnail) && !failedThumbs[vid.id];
            return (
              <article
                key={vid.id}
                className="silk-card silk-card-lg group p-4 flex flex-col justify-between text-left"
              >
                <div>
                  <button
                    type="button"
                    onClick={() => setActiveEmbed(vid)}
                    className="relative aspect-video w-full overflow-hidden rounded-3xl bg-black/40 block"
                    aria-label={`Play ${vid.title}`}
                  >
                    {hasThumb ? (
                      <img
                        src={vid.thumbnail}
                        alt={vid.title}
                        referrerPolicy="no-referrer"
                        onError={() => setFailedThumbs((prev) => ({ ...prev, [vid.id]: true }))}
                        className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[var(--ink-dim)]">
                        <Film className="h-8 w-8" />
                      </div>
                    )}

                    <div className="absolute inset-0 flex items-center justify-center bg-black/25 group-hover:bg-black/10 transition-colors">
                      <span className="silk-ctl silk-ctl-icon !h-11 !w-11 flex items-center justify-center text-[var(--ink)]">
                        <Play className="h-5 w-5 fill-current ml-0.5" />
                      </span>
                    </div>
                  </button>

                  <div className="mt-3">
                    <div className="flex items-center justify-between gap-3 text-[11px] text-[var(--ink-dim)] mb-1">
                      <span className="silk-url truncate text-[var(--accent-primary)]">{vid.displayedUrl}</span>
                      {vid.publishedDate && <span className="shrink-0">{vid.publishedDate}</span>}
                    </div>

                    <h3 className="text-sm font-semibold text-[var(--ink)] line-clamp-2 leading-snug">
                      <button
                        type="button"
                        onClick={() => setActiveEmbed(vid)}
                        className="text-left hover:underline"
                      >
                        {vid.title}
                      </button>
                    </h3>

                    <p className="mt-1.5 text-xs text-[var(--ink-dim)] line-clamp-2">{vid.snippet}</p>
                  </div>
                </div>

                <div className="mt-3 pt-2.5 silk-hairline flex items-center justify-between text-xs">
                  {vid.views ? (
                    <span className="silk-url text-[var(--ink-dim)] inline-flex items-center gap-1">
                      <Eye className="h-3 w-3" />
                      {vid.views}
                    </span>
                  ) : (
                    <span className="silk-url text-[var(--accent-warm)]">{vid.engine}</span>
                  )}

                  <a
                    href={vid.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--ink-dim)] hover:text-[var(--ink)]"
                  >
                    <span>Open Source</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="silk-card silk-card-lg p-12 text-center text-sm text-[var(--ink-dim)]">
          No videos found. Search for a topic to browse privacy-enhanced video streams.
        </div>
      )}

      {activeEmbed && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xl p-4"
        >
          <div className="silk-card silk-card-lg relative max-w-4xl w-full overflow-hidden">
            <div className="flex items-center justify-between p-3.5 pl-6 text-xs silk-hairline border-t-0 border-b border-b-white/[0.07]">
              <span className="font-semibold text-[var(--ink)] truncate pr-4">{activeEmbed.title}</span>
              <button
                onClick={() => setActiveEmbed(null)}
                className="silk-ctl silk-ctl-icon text-[var(--ink)]"
                aria-label="Close video player"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="aspect-video w-full bg-black">
              {activeEmbed.embedUrl ? (
                <iframe
                  src={activeEmbed.embedUrl}
                  title={activeEmbed.title}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  className="h-full w-full border-0"
                />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center gap-3 text-[var(--ink-dim)] text-xs">
                  <p>In-page player unavailable for this stream.</p>
                  <a
                    href={activeEmbed.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="silk-ctl silk-ctl-md silk-tint-sapphire font-medium text-[var(--ink)]"
                  >
                    Open Video Directly
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
