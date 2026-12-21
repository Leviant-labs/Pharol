'use client';

import React from 'react';
import { History, Bookmark, Trash2, ArrowUpRight, Search } from 'lucide-react';
import { LocalHistoryItem, SavedBookmark } from '@/lib/search-types';
import { OpticalGlassPane, OpticalAperture } from './OpticalGlassPane';

interface LocalHistoryWidgetProps {
  history: LocalHistoryItem[];
  bookmarks: SavedBookmark[];
  onSelectQuery: (query: string) => void;
  onRemoveHistory: (id: string) => void;
  onClearHistory: () => void;
}

export function LocalHistoryWidget({
  history,
  bookmarks,
  onSelectQuery,
  onRemoveHistory,
  onClearHistory,
}: LocalHistoryWidgetProps) {
  const [tab, setTab] = React.useState<'history' | 'bookmarks'>('history');

  const formatTime = (ts: number) => {
    try {
      return new Date(ts).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
      });
    } catch {
      return 'Recent';
    }
  };

  return (
    <OpticalGlassPane className="h-full p-6 transition-colors" contentClassName="h-full flex flex-col">
      <div className="flex items-center justify-between pb-4">
        <div className="flex items-center gap-3.5 text-sm">
          <button
            onClick={() => setTab('history')}
            className={`flex items-center gap-1.5 font-medium transition-colors whitespace-nowrap ${
              tab === 'history'
                ? 'text-neutral-950 dark:text-white font-semibold'
                : 'text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-300'
            }`}
          >
            <History className="h-4 w-4" />
            <span>History</span>
            <span className="font-mono text-xs tabular-nums text-neutral-400">
              {history.length}
            </span>
          </button>

          <span className="text-neutral-300 dark:text-neutral-700" aria-hidden="true">·</span>

          <button
            onClick={() => setTab('bookmarks')}
            className={`flex items-center gap-1.5 font-medium transition-colors whitespace-nowrap ${
              tab === 'bookmarks'
                ? 'text-neutral-950 dark:text-white font-semibold'
                : 'text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-300'
            }`}
          >
            <Bookmark className="h-4 w-4" />
            <span>Saved</span>
            <span className="font-mono text-xs tabular-nums text-neutral-400">
              {bookmarks.length}
            </span>
          </button>
        </div>

        {tab === 'history' && history.length > 0 && (
          <button
            onClick={onClearHistory}
            className="text-xs text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200 flex items-center gap-1 transition-colors"
            title="Clear all browser search history"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear</span>
          </button>
        )}
      </div>

      <OpticalAperture density="text" className="flex-1 p-3 flex flex-col">
        {tab === 'history' ? (
          history.length === 0 ? (
            <div className="flex-1 flex items-center justify-center py-8 px-4 text-center text-sm text-neutral-400 leading-[1.6] [text-wrap:pretty]">
              No recent searches yet. Queries remain locally in your browser.
            </div>
          ) : (
            <div className="space-y-1">
              {history.slice(0, 6).map((item) => (
                <div
                  key={item.id}
                  className="group flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 hover:bg-neutral-900/5 dark:hover:bg-white/[0.05] transition-colors"
                >
                  <button
                    onClick={() => onSelectQuery(item.query)}
                    className="flex items-center gap-2.5 text-sm text-neutral-700 dark:text-neutral-200 hover:text-neutral-950 dark:hover:text-white truncate text-left"
                  >
                    <Search className="h-3.5 w-3.5 text-neutral-400 shrink-0" />
                    <span className="truncate">{item.query}</span>
                  </button>
                  <div className="flex items-center gap-2 text-xs text-neutral-400 shrink-0">
                    <span className="tabular-nums">{formatTime(item.timestamp)}</span>
                    <button
                      onClick={() => onRemoveHistory(item.id)}
                      className="opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100 hover:text-neutral-800 dark:hover:text-neutral-200"
                      aria-label={`Remove ${item.query} from history`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : bookmarks.length === 0 ? (
          <div className="flex-1 flex items-center justify-center py-8 px-4 text-center text-sm text-neutral-400 leading-[1.6] [text-wrap:pretty]">
            No saved results yet. Save any result to access it locally.
          </div>
        ) : (
          <div className="space-y-2.5 p-1">
            {bookmarks.slice(0, 6).map((bm) => (
              <div key={bm.id} className="text-left text-sm">
                <a
                  href={bm.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-neutral-800 hover:text-neutral-950 hover:underline dark:text-neutral-100 dark:hover:text-white line-clamp-1 flex items-center gap-1.5"
                >
                  <span className="truncate">{bm.title}</span>
                  <ArrowUpRight className="h-3.5 w-3.5 text-neutral-400 shrink-0" />
                </a>
                <div className="text-xs text-neutral-400 truncate font-mono mt-0.5">{bm.url}</div>
              </div>
            ))}
          </div>
        )}
      </OpticalAperture>
    </OpticalGlassPane>
  );
}
