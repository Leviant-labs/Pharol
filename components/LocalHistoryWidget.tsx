'use client';

import React from 'react';
import { History, Bookmark, Trash2, ArrowUpRight, Search } from 'lucide-react';
import { LocalHistoryItem, SavedBookmark } from '@/lib/search-types';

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

  const tabCls = (active: boolean) =>
    `silk-track-item inline-flex items-center gap-1.5 ${active ? 'font-semibold' : ''}`;

  return (
    <div className="silk-card silk-card-sm h-full p-6 flex flex-col">
      <div className="silk-index pb-3">03 / Local</div>
      <div className="flex items-center justify-between pb-4 gap-2">
        <div className="flex items-center gap-1 text-sm">
          <button
            onClick={() => setTab('history')}
            aria-current={tab === 'history' ? 'true' : undefined}
            className={tabCls(tab === 'history')}
          >
            <History className="h-4 w-4" />
            <span>History</span>
            <span className="font-mono text-xs tabular-nums">{history.length}</span>
          </button>
          <button
            onClick={() => setTab('bookmarks')}
            aria-current={tab === 'bookmarks' ? 'true' : undefined}
            className={tabCls(tab === 'bookmarks')}
          >
            <Bookmark className="h-4 w-4" />
            <span>Saved</span>
            <span className="font-mono text-xs tabular-nums">{bookmarks.length}</span>
          </button>
        </div>

        {tab === 'history' && history.length > 0 && (
          <button
            onClick={onClearHistory}
            className="silk-ctl silk-ctl-sm text-[var(--ink-dim)] flex items-center gap-1"
            title="Clear all browser search history"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear</span>
          </button>
        )}
      </div>

      <div className="silk-well flex-1 p-3 flex flex-col">
        {tab === 'history' ? (
          history.length === 0 ? (
            <div className="flex-1 flex items-center justify-center py-8 px-4 text-center text-sm text-[var(--ink-dim)] leading-[1.6] [text-wrap:pretty]">
              No recent searches yet. Queries remain locally in your browser.
            </div>
          ) : (
            <div className="space-y-1">
              {history.slice(0, 6).map((item) => (
                <div
                  key={item.id}
                  className="group flex items-center justify-between gap-2 px-2.5 py-2 transition-colors"
                >
                  <button
                    onClick={() => onSelectQuery(item.query)}
                    className="flex items-center gap-2.5 text-sm text-[var(--ink)] hover:text-white truncate text-left"
                  >
                    <Search className="h-3.5 w-3.5 text-[var(--ink-faint)] shrink-0" />
                    <span className="truncate">{item.query}</span>
                  </button>
                  <div className="flex items-center gap-3 text-xs text-[var(--ink-faint)] shrink-0">
                    <span className="silk-url">{formatTime(item.timestamp)}</span>
                    <button
                      onClick={() => onRemoveHistory(item.id)}
                      className="opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100 hover:text-white"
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
          <div className="flex-1 flex items-center justify-center py-8 px-4 text-center text-sm text-[var(--ink-dim)] leading-[1.6] [text-wrap:pretty]">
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
                  className="font-medium text-[var(--ink)] hover:text-white hover:underline line-clamp-1 flex items-center gap-1.5"
                >
                  <span className="truncate">{bm.title}</span>
                  <ArrowUpRight className="h-3.5 w-3.5 text-[var(--ink-faint)] shrink-0" />
                </a>
                <div className="silk-url text-[var(--accent-signal)] truncate mt-0.5">{bm.url}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}