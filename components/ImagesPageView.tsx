'use client';

import React, { useState } from 'react';
import { Search, Image as ImageIcon, ExternalLink, X, ChevronDown } from 'lucide-react';
import { SearchResult } from '@/lib/search-types';

interface ImagesPageViewProps {
  images: SearchResult[];
  loading: boolean;
  query: string;
  onUpdateQuery: (q: string) => void;
  onSearch: (q: string) => void;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
}

export function ImagesPageView({
  images,
  loading,
  query,
  onUpdateQuery,
  onSearch,
  hasMore,
  loadingMore,
  onLoadMore,
}: ImagesPageViewProps) {
  const [selectedImage, setSelectedImage] = useState<SearchResult | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  return (
    <div className="silk-shell py-7">
      <div className="mb-7 space-y-3">
        <div className="silk-index">01 / Images</div>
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
              placeholder="Search Openverse & Wikimedia Commons images..."
              aria-label="Search images"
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
            Search Images
          </button>
        </form>
      </div>

      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3 py-4">
          {Array.from({ length: 12 }).map((_, n) => (
            <div key={n} className="silk-card silk-card-sm aspect-square animate-pulse" />
          ))}
        </div>
      ) : images.length > 0 ? (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-3">
            {images.map((img) => {
              const broken = failedImages[img.id];
              return (
                <button
                  key={img.id}
                  type="button"
                  onClick={() => setSelectedImage(img)}
                  className="silk-card silk-card-sm group relative overflow-hidden aspect-square text-left"
                >
                  {!broken ? (
                    <img
                      src={img.thumbnail || img.url}
                      alt={img.title}
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      onError={() => setFailedImages((prev) => ({ ...prev, [img.id]: true }))}
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center p-2 text-[var(--ink-dim)]">
                      <ImageIcon className="h-6 w-6 mb-1" />
                      <span className="text-[11px] line-clamp-2 text-center">{img.title}</span>
                    </div>
                  )}
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity p-3 flex flex-col justify-end">
                    <p className="text-[11px] font-medium text-[var(--ink)] line-clamp-1">{img.title}</p>
                    <div className="flex items-center justify-between silk-url text-[10px] text-[var(--ink-dim)] mt-0.5">
                      <span className="truncate text-[var(--accent-primary)]">{img.displayedUrl}</span>
                      {img.imageWidth && img.imageHeight && (
                        <span className="shrink-0 ml-2">
                          {img.imageWidth}×{img.imageHeight}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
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
                <span>{loadingMore ? 'Loading more images...' : 'Load More Images'}</span>
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="silk-card silk-card-lg p-12 text-center text-sm text-[var(--ink-dim)]">
          No images found. Search for a topic to browse Openverse &amp; Wikimedia repositories.
        </div>
      )}

      {selectedImage && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xl p-4"
        >
          <div className="silk-card silk-card-lg relative max-w-4xl w-full overflow-hidden flex flex-col md:flex-row">
            <button
              onClick={() => setSelectedImage(null)}
              className="silk-ctl silk-ctl-icon absolute top-3 right-3 z-10 text-[var(--ink)]"
              aria-label="Close image preview"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="flex-1 bg-black/60 flex items-center justify-center p-4 min-h-[320px] max-h-[70vh]">
              <img
                src={selectedImage.thumbnail || selectedImage.url}
                alt={selectedImage.title}
                referrerPolicy="no-referrer"
                className="max-h-full max-w-full object-contain rounded-2xl"
              />
            </div>

            <div className="w-full md:w-80 p-5 flex flex-col justify-between silk-hairline md:border-t-0 md:border-l md:border-l-white/[0.07] text-left text-xs">
              <div className="space-y-3">
                <div className="silk-index">02 / Image Details</div>
                <h3 className="text-sm font-semibold text-[var(--ink)] leading-snug">
                  {selectedImage.title}
                </h3>
                <p className="text-[var(--ink-dim)] leading-relaxed text-xs">{selectedImage.snippet}</p>

                <div className="space-y-2 pt-3 silk-hairline text-[var(--ink-dim)]">
                  <div className="flex justify-between">
                    <span>Source</span>
                    <span className="silk-url text-[var(--accent-warm)]">{selectedImage.engine}</span>
                  </div>
                  {selectedImage.imageWidth && selectedImage.imageHeight && (
                    <div className="flex justify-between">
                      <span>Dimensions</span>
                      <span className="silk-url text-[var(--ink)]">
                        {selectedImage.imageWidth} × {selectedImage.imageHeight}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span>Host</span>
                    <span className="silk-url truncate max-w-[150px] text-[var(--accent-primary)]">{selectedImage.displayedUrl}</span>
                  </div>
                </div>
              </div>

              <div className="pt-4 mt-4 silk-hairline">
                <a
                  href={selectedImage.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="silk-ctl silk-ctl-md silk-tint-sapphire w-full flex items-center justify-center gap-1.5 text-[var(--ink)]"
                >
                  <span>Visit Source</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
