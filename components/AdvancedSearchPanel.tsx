'use client';

import React, { useMemo, useState } from 'react';
import {
  SlidersHorizontal,
  X,
  Globe,
  FileText,
  Search,
  Clock,
  Zap,
  RotateCcw,
  Save,
} from 'lucide-react';
import { PROVIDER_MANIFEST } from '@/lib/providers/manifest';
import { BANG_SHORTCUTS } from '@/lib/search-engine';
import type { EngineHealth, TimeRange } from '@/lib/search-types';

interface AdvancedSearchPanelProps {
  isOpen: boolean;
  onClose: () => void;
  query: string;
  onUpdateQuery: (newQuery: string) => void;
  onApplyAndSearch: () => void;
  defaultEngines: string[];
  ephemeralEngines: string[] | null;
  onToggleEphemeralEngine: (engine: string) => void;
  onResetEphemeralEngines: () => void;
  onSaveEnginesAsDefault: (engines: string[]) => Promise<void> | void;
  timeRange: TimeRange;
  onChangeTimeRange: (range: TimeRange) => void;
  engineHealth?: EngineHealth[];
}

export function AdvancedSearchPanel({
  isOpen,
  onClose,
  query,
  onUpdateQuery,
  onApplyAndSearch,
  defaultEngines,
  ephemeralEngines,
  onToggleEphemeralEngine,
  onResetEphemeralEngines,
  onSaveEnginesAsDefault,
  timeRange,
  onChangeTimeRange,
  engineHealth = [],
}: AdvancedSearchPanelProps) {
  const [customSite, setCustomSite] = useState('');
  const [excludeTerm, setExcludeTerm] = useState('');
  const [savingDefault, setSavingDefault] = useState(false);

  const engineGroups = useMemo(() => {
    const coreEngines = PROVIDER_MANIFEST.filter((p) => p.kind === 'web').map((p) => ({
      id: p.id,
      label: p.label,
    }));
    const devEngines = PROVIDER_MANIFEST.filter((p) => p.kind === 'code').map((p) => ({
      id: p.id,
      label: p.label,
    }));
    const scienceEngines = PROVIDER_MANIFEST.filter((p) => p.kind === 'science').map((p) => ({
      id: p.id,
      label: p.label,
    }));
    const keylessAiEngines = PROVIDER_MANIFEST.filter(
      (p) => p.kind === 'ai' && p.id !== 'jina-search'
    ).map((p) => ({
      id: p.id,
      label: p.label,
    }));
    return { coreEngines, devEngines, scienceEngines, keylessAiEngines };
  }, []);

  if (!isOpen) return null;

  const displayedEngines = ephemeralEngines ?? defaultEngines;
  const isOverrideActive = ephemeralEngines !== null;

  const handleSaveDefault = async () => {
    setSavingDefault(true);
    try {
      await onSaveEnginesAsDefault(displayedEngines);
    } finally {
      setSavingDefault(false);
    }
  };

  const insertBangIntoSearchBar = (bangToken: string) => {
    const stripped = query
      .replace(/(?:^|\s)![a-zA-Z0-9]+(?=\s|$)/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const alreadyActive = new RegExp(`(?:^|\\s)${bangToken}(?=\\s|$)`, 'i').test(query);
    if (alreadyActive) {
      onUpdateQuery(stripped);
    } else {
      onUpdateQuery(stripped ? `${stripped} ${bangToken}` : `${bangToken} `);
    }
  };

  const appendSyntax = (syntax: string) => {
    let clean = query.trim();
    if (clean.includes(syntax)) {
      clean = clean.replace(syntax, '').replace(/\s+/g, ' ').trim();
    } else {
      clean = clean ? `${clean} ${syntax}` : syntax;
    }
    onUpdateQuery(clean);
  };

  const setSiteFilter = (domain: string) => {
    const clean = query.replace(/\bsite:[^\s]+/gi, '').replace(/\s+/g, ' ').trim();
    if (!domain) {
      onUpdateQuery(clean);
    } else {
      onUpdateQuery(clean ? `${clean} site:${domain}` : `site:${domain}`);
    }
  };

  const setFiletypeFilter = (ext: string) => {
    const clean = query.replace(/\b(?:filetype|ext):[^\s]+/gi, '').replace(/\s+/g, ' ').trim();
    if (!ext) {
      onUpdateQuery(clean);
    } else {
      onUpdateQuery(clean ? `${clean} filetype:${ext}` : `filetype:${ext}`);
    }
  };

  const addExclusion = (term: string) => {
    if (!term.trim()) return;
    const cleanTerm = term.trim().replace(/^-/, '');
    const op = `-${cleanTerm}`;
    if (!query.includes(op)) {
      const clean = query.trim() ? `${query.trim()} ${op}` : op;
      onUpdateQuery(clean);
    }
    setExcludeTerm('');
  };

  const addExactQuotes = () => {
    if (query.trim() && !query.includes('"')) {
      onUpdateQuery(`"${query.trim()}"`);
    }
  };

  const timeRanges: Array<{ id: TimeRange; label: string }> = [
    { id: 'all', label: 'Any time' },
    { id: 'day', label: '24h' },
    { id: 'week', label: 'Week' },
    { id: 'month', label: 'Month' },
    { id: 'year', label: 'Year' },
  ];

  const quickSites = ['wikipedia.org', 'github.com', 'arxiv.org', 'news.ycombinator.com', 'gov', 'edu'];
  const filetypes = ['pdf', 'doc', 'txt', 'csv', 'epub'];

  const healthById = new Map(engineHealth.map((h) => [h.engine.toLowerCase(), h]));

  const renderEngineButton = (eng: { id: string; label: string }) => {
    const active = displayedEngines.includes(eng.id);
    const health = healthById.get(eng.id);
    const statusText = !active
      ? 'OFF'
      : health
      ? health.status === 'ok'
        ? `${health.count} hits`
        : health.status === 'cooldown'
        ? 'cooldown'
        : health.status === 'timeout'
        ? 'timeout'
        : health.status === 'error'
        ? 'error'
        : '0 hits'
      : 'ON';

    return (
      <button
        key={eng.id}
        type="button"
        onClick={() => onToggleEphemeralEngine(eng.id)}
        title={
          health
            ? `${eng.label}: ${health.status} (${health.count} hits in ${health.durationMs}ms)`
            : `Toggle temporary override for ${eng.label}`
        }
        className={`flex items-center justify-between gap-1.5 squircle-sm px-2.5 py-1.5 text-xs transition-colors ${
          active
            ? 'pharol-glass-chip font-medium text-neutral-950 dark:text-white ring-1 ring-white/30'
            : 'pharol-glass-inset text-neutral-500 dark:text-neutral-400 opacity-75'
        }`}
      >
        <span className="truncate">{eng.label}</span>
        <span
          className={`text-[0.6875rem] font-mono tabular-nums shrink-0 ${
            health &&
            active &&
            (health.status === 'timeout' ||
              health.status === 'error' ||
              health.status === 'cooldown')
              ? 'text-amber-600 dark:text-amber-400'
              : health && active && health.status === 'ok'
              ? 'text-emerald-700 dark:text-emerald-400'
              : ''
          }`}
        >
          {statusText}
        </span>
      </button>
    );
  };

  return (
    <div className="relative squircle-xl pharol-liquid-glass pharol-liquid-iridescent p-5 transition-all mb-6">
      <div className="flex items-center justify-between pb-3 border-b border-neutral-900/10 dark:border-white/[0.08]">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-neutral-600 dark:text-neutral-300" />
          <h2 className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
            Search Syntax, !Bangs &amp; Ephemeral Engine Overrides
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="squircle-xs pharol-glass-chip p-1 text-neutral-600 dark:text-neutral-200"
          aria-label="Close advanced search panel"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Clickable !Bang Shortcuts */}
      <div className="pt-4 pb-4 border-b border-neutral-900/10 dark:border-white/[0.08] text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
          <div className="font-medium text-neutral-900 dark:text-neutral-200 flex items-center gap-1.5">
            <Zap className="h-3.5 w-3.5 text-neutral-500 dark:text-neutral-300" />
            <span>!Bang Quick Targets (inserts into search bar)</span>
          </div>
          <span className="text-[0.75rem] text-neutral-500 dark:text-neutral-400">
            Click to insert or remove from query
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {BANG_SHORTCUTS.map((b) => {
            const active = new RegExp(`(?:^|\\s)${b.bang}(?=\\s|$)`, 'i').test(query);
            return (
              <button
                key={b.bang}
                type="button"
                onClick={() => insertBangIntoSearchBar(b.bang)}
                title={b.description}
                className={`inline-flex items-center gap-1.5 squircle-xs px-3 py-1 text-xs transition-colors ${
                  active
                    ? 'pharol-liquid-btn font-medium'
                    : 'pharol-glass-chip text-neutral-700 dark:text-neutral-200'
                }`}
              >
                <span className="font-mono font-semibold">{b.bang}</span>
                <span className="text-[0.75rem] opacity-75">{b.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-4 text-xs">
        {/* Column 1: Domain & Time Range */}
        <div className="space-y-4">
          <div className="space-y-2.5">
            <div className="font-medium text-neutral-900 dark:text-neutral-200 flex items-center gap-1.5">
              <Globe className="h-3.5 w-3.5 text-neutral-500" />
              <span>Domain Filter (site:)</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {quickSites.map((site) => {
                const active = query.includes(`site:${site}`);
                return (
                  <button
                    key={site}
                    type="button"
                    onClick={() => setSiteFilter(active ? '' : site)}
                    className={`squircle-xs px-3 py-1 text-xs font-mono transition-colors ${
                      active
                        ? 'pharol-liquid-btn font-medium'
                        : 'pharol-glass-chip text-neutral-700 dark:text-neutral-200'
                    }`}
                  >
                    site:{site}
                  </button>
                );
              })}
            </div>

            <div className="flex gap-1.5">
              <input
                type="text"
                placeholder="Custom domain (e.g. bbc.com)"
                value={customSite}
                onChange={(e) => setCustomSite(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (customSite) {
                      setSiteFilter(customSite.trim());
                      setCustomSite('');
                    }
                  }
                }}
                className="flex-1 squircle-sm pharol-glass-inset px-3 py-1.5 text-xs text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-1 focus:ring-sky-400/25"
              />
              <button
                type="button"
                onClick={() => {
                  if (customSite) {
                    setSiteFilter(customSite.trim());
                    setCustomSite('');
                  }
                }}
                className="squircle-sm pharol-glass-chip px-3.5 py-1.5 font-medium text-neutral-800 dark:text-neutral-100"
              >
                Set
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <div className="font-medium text-neutral-900 dark:text-neutral-200 flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-neutral-500" />
              <span>Freshness / Time Range</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {timeRanges.map((tr) => (
                <button
                  key={tr.id}
                  type="button"
                  onClick={() => onChangeTimeRange(tr.id)}
                  className={`squircle-xs px-3 py-1 text-xs transition-colors ${
                    timeRange === tr.id
                      ? 'pharol-liquid-btn font-medium'
                      : 'pharol-glass-chip text-neutral-700 dark:text-neutral-200'
                  }`}
                >
                  {tr.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Column 2: Filetypes & Match Operators */}
        <div className="space-y-3">
          <div className="font-medium text-neutral-900 dark:text-neutral-200 flex items-center gap-1.5">
            <FileText className="h-3.5 w-3.5 text-neutral-500" />
            <span>Filetypes &amp; Match Operators</span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {filetypes.map((ext) => {
              const active = query.includes(`filetype:${ext}`);
              return (
                <button
                  key={ext}
                  type="button"
                  onClick={() => setFiletypeFilter(active ? '' : ext)}
                  className={`squircle-xs px-3 py-1 text-xs font-mono transition-colors ${
                    active
                      ? 'pharol-liquid-btn font-medium'
                      : 'pharol-glass-chip text-neutral-700 dark:text-neutral-200'
                  }`}
                >
                  filetype:{ext}
                </button>
              );
            })}
          </div>

          <div className="pt-1 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={addExactQuotes}
              className="squircle-xs pharol-glass-chip px-3 py-1 text-xs text-neutral-700 dark:text-neutral-200"
            >
              Exact Match (&quot;phrase&quot;)
            </button>
            <button
              type="button"
              onClick={() => appendSyntax('intitle:')}
              className="squircle-xs pharol-glass-chip px-3 py-1 text-xs font-mono text-neutral-700 dark:text-neutral-200"
            >
              intitle:
            </button>
          </div>

          <div className="flex gap-1.5 pt-1">
            <input
              type="text"
              placeholder="Exclude term (e.g. ads)"
              value={excludeTerm}
              onChange={(e) => setExcludeTerm(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addExclusion(excludeTerm);
                }
              }}
              className="flex-1 squircle-sm pharol-glass-inset px-3 py-1.5 text-xs text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-1 focus:ring-sky-400/25"
            />
            <button
              type="button"
              onClick={() => addExclusion(excludeTerm)}
              className="squircle-sm pharol-glass-chip px-3.5 py-1.5 font-medium text-neutral-800 dark:text-neutral-100"
            >
              Exclude
            </button>
          </div>
        </div>

        {/* Column 3: Ephemeral Engine Overrides + Profile Persistence */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="font-medium text-neutral-900 dark:text-neutral-200 flex items-center gap-1.5">
              <SlidersHorizontal className="h-3.5 w-3.5 text-neutral-500" />
              <span>Upstream Sources</span>
            </div>
            <span
              className={`text-[0.6875rem] font-mono ${
                isOverrideActive
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-neutral-500 dark:text-neutral-400'
              }`}
            >
              {isOverrideActive ? 'Temporary override' : 'Profile default'}
            </span>
          </div>

          <div className="space-y-3 max-h-[260px] overflow-y-auto optical-scroll pr-1">
            <div>
              <div className="text-[0.6875rem] font-medium uppercase tracking-wider text-neutral-400 mb-1.5">
                Core Web &amp; Reference
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {engineGroups.coreEngines.map(renderEngineButton)}
              </div>
            </div>

            <div>
              <div className="text-[0.6875rem] font-medium uppercase tracking-wider text-neutral-400 mb-1.5">
                Developer, Docs &amp; Packages
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {engineGroups.devEngines.map(renderEngineButton)}
              </div>
            </div>

            <div>
              <div className="text-[0.6875rem] font-medium uppercase tracking-wider text-neutral-400 mb-1.5">
                Academic &amp; Data Repositories
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {engineGroups.scienceEngines.map(renderEngineButton)}
              </div>
            </div>

            <div>
              <div className="text-[0.6875rem] font-medium uppercase tracking-wider text-neutral-400 mb-1.5">
                Keyless AI &amp; MCP Pools
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {engineGroups.keylessAiEngines.map(renderEngineButton)}
              </div>
            </div>
          </div>

          <div className="pt-1 flex flex-col gap-2">
            {isOverrideActive && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onResetEphemeralEngines}
                  className="flex-1 inline-flex items-center justify-center gap-1 squircle-xs pharol-glass-chip py-1.5 px-2.5 text-[0.75rem] text-neutral-700 dark:text-neutral-200"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset</span>
                </button>
                <button
                  type="button"
                  disabled={savingDefault}
                  onClick={handleSaveDefault}
                  className="flex-1 inline-flex items-center justify-center gap-1 squircle-xs pharol-glass-chip py-1.5 px-2.5 text-[0.75rem] text-neutral-900 dark:text-white disabled:opacity-50"
                >
                  <Save className="h-3 w-3" />
                  <span>{savingDefault ? 'Saving…' : 'Save as default'}</span>
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onApplyAndSearch}
              className="w-full flex items-center justify-center gap-2 squircle-sm pharol-liquid-btn py-2 text-xs font-medium"
            >
              <Search className="h-3.5 w-3.5" />
              <span>Apply Filters &amp; Search</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
