'use client';

import React, { useState } from 'react';
import { Download, Globe, Plus, Rss, Trash2, Upload } from 'lucide-react';
import {
  parseOpmlFeeds,
  serializeOpmlFeeds,
  type CustomFeedConfig,
} from '@/lib/search/opml';
import {
  VALID_GNEWS_DECODE_MODES,
  VALID_SEARCH_REGIONS,
  type GoogleNewsDecodeMode,
  type SearchProfile,
} from '@/lib/search/profile-schema';
import { validateFeedUrl } from '@/lib/search/url-utils';
import type { SearchRegion } from '@/lib/search-types';
import { OpticalAperture } from '../OpticalGlassPane';

interface RegionFeedsTabProps {
  profile: SearchProfile;
  onChangeProfile: (next: SearchProfile) => void;
}

const REGION_LABELS: Record<SearchRegion, string> = {
  auto: 'Auto (Query & Browser Locale)',
  global: 'Global International',
  'pt-PT': 'Portugal (pt-PT)',
  'pt-BR': 'Brazil (pt-BR)',
  'en-US': 'United States (en-US)',
  'en-GB': 'United Kingdom (en-GB)',
  'es-ES': 'Spain (es-ES)',
  'fr-FR': 'France (fr-FR)',
  'de-DE': 'Germany (de-DE)',
};

export function RegionFeedsTab({
  profile,
  onChangeProfile,
}: RegionFeedsTabProps) {
  const [newName, setNewName] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newTopic, setNewTopic] = useState('');
  const [feedError, setFeedError] = useState('');
  const [opmlNotice, setOpmlNotice] = useState('');

  const feeds = profile.news.customFeeds;

  const updateNews = (patch: Partial<SearchProfile['news']>) => {
    onChangeProfile({
      ...profile,
      news: {
        ...profile.news,
        ...patch,
      },
    });
  };

  const handleAddFeed = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedError('');
    setOpmlNotice('');

    if (feeds.length >= 25) {
      setFeedError('Maximum of 25 custom feeds reached.');
      return;
    }

    const validUrl = validateFeedUrl(newUrl);
    if (!validUrl) {
      setFeedError('Enter a valid public HTTP(S) feed URL (localhost/private IPs are blocked).');
      return;
    }

    if (feeds.some((f) => f.url === validUrl)) {
      setFeedError('This feed URL is already listed.');
      return;
    }

    const nextFeed: CustomFeedConfig = {
      name: newName.trim() || new URL(validUrl).hostname,
      url: validUrl,
      enabled: true,
      ...(newTopic ? { topic: newTopic } : {}),
    };

    updateNews({ customFeeds: [...feeds, nextFeed] });
    setNewName('');
    setNewUrl('');
    setNewTopic('');
  };

  const handleToggleFeed = (idx: number) => {
    const next = feeds.map((f, i) => (i === idx ? { ...f, enabled: !f.enabled } : f));
    updateNews({ customFeeds: next });
  };

  const handleRemoveFeed = (idx: number) => {
    updateNews({ customFeeds: feeds.filter((_, i) => i !== idx) });
  };

  const handleOpmlImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setFeedError('');
    setOpmlNotice('');
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseOpmlFeeds(text, 25);
      const existingUrls = new Set(feeds.map((f) => f.url));
      const merged = [...feeds];
      let added = 0;
      for (const feed of parsed) {
        if (merged.length >= 25) break;
        if (existingUrls.has(feed.url)) continue;
        existingUrls.add(feed.url);
        merged.push(feed);
        added++;
      }
      updateNews({ customFeeds: merged });
      setOpmlNotice(
        `Imported ${added} public RSS feed${added === 1 ? '' : 's'} from OPML (${merged.length}/25 active).`
      );
    } catch {
      setFeedError('Unable to read OPML file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleOpmlExport = () => {
    const xml = serializeOpmlFeeds(feeds);
    const blob = new Blob([xml], { type: 'text/x-opml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'pharol-custom-feeds.opml';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* News Region & Decoding Defaults */}
      <OpticalAperture density="display" className="p-4 space-y-3.5">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-neutral-900 dark:text-neutral-100">
          <Globe className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
          <span>Regional Wires &amp; News Decoding</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="space-y-1">
            <label htmlFor="news-region" className="block font-medium text-neutral-800 dark:text-neutral-200">
              Default News Region
            </label>
            <select
              id="news-region"
              value={profile.news.region}
              onChange={(e) => updateNews({ region: e.target.value as SearchRegion })}
              className="w-full squircle-sm pharol-glass-inset px-2.5 py-2 text-xs text-neutral-900 dark:text-neutral-100"
            >
              {VALID_SEARCH_REGIONS.map((reg) => (
                <option key={reg} value={reg}>
                  {REGION_LABELS[reg]}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="news-gnews-decode" className="block font-medium text-neutral-800 dark:text-neutral-200">
              Google News Decoding
            </label>
            <select
              id="news-gnews-decode"
              value={profile.news.googleNewsDecode}
              onChange={(e) =>
                updateNews({ googleNewsDecode: e.target.value as GoogleNewsDecodeMode })
              }
              className="w-full squircle-sm pharol-glass-inset px-2.5 py-2 text-xs text-neutral-900 dark:text-neutral-100"
            >
              {VALID_GNEWS_DECODE_MODES.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="news-max-decodes" className="block font-medium text-neutral-800 dark:text-neutral-200">
              Max Hybrid Decodes
            </label>
            <input
              id="news-max-decodes"
              type="number"
              min={0}
              max={12}
              value={profile.news.maxGoogleNewsDecodes}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (Number.isFinite(n)) {
                  updateNews({ maxGoogleNewsDecodes: Math.max(0, Math.min(12, Math.round(n))) });
                }
              }}
              className="w-full squircle-sm pharol-glass-inset px-2.5 py-2 text-xs font-mono text-neutral-900 dark:text-neutral-100"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-4 pt-1 text-xs">
          <label htmlFor="news-substack" className="flex items-center gap-2 cursor-pointer">
            <input
              id="news-substack"
              type="checkbox"
              checked={profile.news.substackSearch}
              onChange={(e) => updateNews({ substackSearch: e.target.checked })}
              className="accent-sky-500"
            />
            <span className="text-neutral-800 dark:text-neutral-200">
              Search Substack posts on explicit queries
            </span>
          </label>

          <label htmlFor="news-empty-ai" className="flex items-center gap-2 cursor-pointer">
            <input
              id="news-empty-ai"
              type="checkbox"
              checked={profile.news.runOnEmptyQuery}
              onChange={(e) => updateNews({ runOnEmptyQuery: e.target.checked })}
              className="accent-sky-500"
            />
            <span className="text-neutral-800 dark:text-neutral-200">
              Allow AI news slot during passive topic browsing
            </span>
          </label>
        </div>
      </OpticalAperture>

      {/* Custom RSS / Atom Feeds & OPML Import/Export */}
      <OpticalAperture density="text" className="p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-neutral-900 dark:text-neutral-100">
            <Rss className="h-3.5 w-3.5 text-amber-500" />
            <span>Custom RSS / Atom Feeds ({feeds.length}/25)</span>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <label className="inline-flex items-center gap-1.5 squircle-xs pharol-glass-chip px-2.5 py-1 cursor-pointer text-neutral-700 dark:text-neutral-200">
              <Upload className="h-3 w-3" />
              <span>Import OPML</span>
              <input
                type="file"
                accept=".opml,.xml,text/xml,application/xml"
                onChange={handleOpmlImport}
                className="sr-only"
              />
            </label>

            <button
              type="button"
              onClick={handleOpmlExport}
              className="inline-flex items-center gap-1.5 squircle-xs pharol-glass-chip px-2.5 py-1 text-neutral-700 dark:text-neutral-200"
            >
              <Download className="h-3 w-3" />
              <span>Export OPML</span>
            </button>
          </div>
        </div>

        <form onSubmit={handleAddFeed} className="grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs">
          <input
            type="text"
            aria-label="Feed name"
            placeholder="Feed label"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            className="sm:col-span-3 squircle-sm pharol-glass-inset px-2.5 py-1.5 text-neutral-900 dark:text-neutral-100"
          />
          <input
            type="url"
            aria-label="Feed URL"
            placeholder="https://example.org/rss.xml"
            value={newUrl}
            onChange={(e) => setNewUrl(e.target.value)}
            required
            className="sm:col-span-5 squircle-sm pharol-glass-inset px-2.5 py-1.5 font-mono text-neutral-900 dark:text-neutral-100"
          />
          <select
            aria-label="Feed topic"
            value={newTopic}
            onChange={(e) => setNewTopic(e.target.value)}
            className="sm:col-span-2 squircle-sm pharol-glass-inset px-2 py-1.5 text-neutral-900 dark:text-neutral-100"
          >
            <option value="">All Topics</option>
            <option value="TOP">TOP</option>
            <option value="TECHNOLOGY">TECH</option>
            <option value="SCIENCE">SCIENCE</option>
            <option value="BUSINESS">BUSINESS</option>
          </select>
          <button
            type="submit"
            className="sm:col-span-2 inline-flex items-center justify-center gap-1 squircle-sm pharol-liquid-btn px-3 py-1.5 font-medium"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add</span>
          </button>
        </form>

        {feedError && (
          <p role="alert" className="text-xs text-amber-600 dark:text-amber-400">
            {feedError}
          </p>
        )}
        {opmlNotice && (
          <p role="status" className="text-xs text-emerald-700 dark:text-emerald-400">
            {opmlNotice}
          </p>
        )}

        {feeds.length === 0 ? (
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            No custom feeds configured yet. Built-in regional wires remain active.
          </p>
        ) : (
          <ul className="max-h-52 overflow-y-auto optical-scroll pr-1 space-y-1.5">
            {feeds.map((feed, idx) => (
              <li
                key={feed.url}
                className="flex items-center justify-between gap-2 squircle-xs pharol-glass-inset px-3 py-2 text-xs"
              >
                <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={feed.enabled !== false}
                    onChange={() => handleToggleFeed(idx)}
                    className="accent-sky-500"
                  />
                  <div className="min-w-0">
                    <div className="font-medium truncate text-neutral-900 dark:text-neutral-100">
                      {feed.name}{' '}
                      {feed.topic && (
                        <span className="font-mono text-[0.6875rem] text-neutral-400">
                          [{feed.topic}]
                        </span>
                      )}
                    </div>
                    <div className="font-mono text-[0.6875rem] truncate text-neutral-500 dark:text-neutral-400">
                      {feed.url}
                    </div>
                  </div>
                </label>

                <button
                  type="button"
                  onClick={() => handleRemoveFeed(idx)}
                  aria-label={`Remove ${feed.name}`}
                  className="squircle-xs pharol-glass-chip p-1.5 text-neutral-500 hover:text-rose-500"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </OpticalAperture>
    </div>
  );
}
