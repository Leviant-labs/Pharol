'use client';

import React from 'react';
import { Settings, Globe } from 'lucide-react';
import { SearchCategory, SearchRegion } from '@/lib/search-types';
import { SilkTrack } from './SilkTrack';

interface NavbarProps {
  currentCategory: SearchCategory;
  onSelectCategory: (cat: SearchCategory) => void;
  region: SearchRegion;
  onChangeRegion: (region: SearchRegion) => void;
  /** Deprecated: app is dark only. Ignored. */
  theme?: 'dark' | 'light';
  /** Deprecated: app is dark only. Ignored. */
  onToggleTheme?: () => void;
  onOpenPrivacyModal: () => void;
  onGoHome: () => void;
  isSearchActive: boolean;
}

const REGION_OPTIONS: Array<{ id: SearchRegion; label: string }> = [
  { id: 'auto', label: 'Auto' },
  { id: 'pt-PT', label: 'Portugal' },
  { id: 'pt-BR', label: 'Brasil' },
  { id: 'global', label: 'Global' },
  { id: 'en-US', label: 'US' },
  { id: 'en-GB', label: 'UK' },
  { id: 'es-ES', label: 'España' },
  { id: 'fr-FR', label: 'France' },
  { id: 'de-DE', label: 'Deutschland' },
];

const CATEGORIES: Array<{ id: SearchCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'images', label: 'Images' },
  { id: 'videos', label: 'Videos' },
  { id: 'news', label: 'News' },
  { id: 'code', label: 'Code' },
  { id: 'science', label: 'Science' },
];

export function Navbar({
  currentCategory,
  onSelectCategory,
  region,
  onChangeRegion,
  onOpenPrivacyModal,
  onGoHome,
}: NavbarProps) {
  const renderTabs = (label: string, className: string) => (
    <SilkTrack as="nav" aria-label={label} className={className}>
      {CATEGORIES.map((cat) => {
        const active = currentCategory === cat.id;
        return (
          <button
            key={cat.id}
            type="button"
            onClick={() => onSelectCategory(cat.id)}
            className="silk-track-item shrink-0"
            aria-current={active ? 'true' : undefined}
          >
            {cat.label}
          </button>
        );
      })}
    </SilkTrack>
  );

  return (
    <header className="sticky top-0 z-40 w-full pointer-events-none pt-4 sm:pt-5">
      <div className="silk-shell flex items-center justify-between gap-4 sm:gap-8">
        <button
          type="button"
          onClick={onGoHome}
          className="pointer-events-auto text-lg font-semibold tracking-tight text-[var(--ink)] hover:opacity-80 transition-opacity whitespace-nowrap shrink-0 px-1 py-1"
          aria-label="Pharol Home"
        >
          Pharol
        </button>

        {renderTabs('Search Categories', 'pointer-events-auto hidden md:inline-flex')}

        <div className="pointer-events-auto flex items-center gap-2.5 shrink-0">
          <div className="silk-ctl silk-ctl-md relative flex items-center text-[var(--ink)]">
            <Globe className="h-4 w-4 text-[var(--ink-dim)] shrink-0 mr-2" aria-hidden="true" />
            <select
              value={region}
              onChange={(e) => onChangeRegion(e.target.value as SearchRegion)}
              aria-label="Search Region"
              title="Country & language targeting (Auto detects query/browser locale)"
              className="bg-transparent pr-1 text-sm font-medium text-[var(--ink)] focus:outline-none cursor-pointer"
            >
              {REGION_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id} className="bg-[#040507] text-[#eef3f8]">
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={onOpenPrivacyModal}
            className="silk-ctl silk-ctl-md flex items-center gap-2 font-medium text-[var(--ink)] whitespace-nowrap shrink-0"
            title="Settings, Privacy, API Keys & MCP"
            aria-label="Settings"
          >
            <Settings className="h-4 w-4" />
            <span className="hidden sm:inline">Settings</span>
          </button>
        </div>
      </div>

      <div className="silk-shell md:hidden pt-3 pb-1">
        {renderTabs(
          'Mobile Search Categories',
          'pointer-events-auto flex max-w-full overflow-x-auto [scrollbar-width:none]'
        )}
      </div>
    </header>
  );
}
