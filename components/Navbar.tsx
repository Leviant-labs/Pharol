'use client';

import React from 'react';
import { Sun, Moon, Settings, Globe } from 'lucide-react';
import { SearchCategory, SearchRegion } from '@/lib/search-types';

interface NavbarProps {
  currentCategory: SearchCategory;
  onSelectCategory: (cat: SearchCategory) => void;
  region: SearchRegion;
  onChangeRegion: (region: SearchRegion) => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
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

export function Navbar({
  currentCategory,
  onSelectCategory,
  region,
  onChangeRegion,
  theme,
  onToggleTheme,
  onOpenPrivacyModal,
  onGoHome,
}: NavbarProps) {
  const categories: Array<{ id: SearchCategory; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'images', label: 'Images' },
    { id: 'videos', label: 'Videos' },
    { id: 'news', label: 'News' },
    { id: 'code', label: 'Code' },
    { id: 'science', label: 'Science' },
  ];

  return (
    <header className="sticky top-0 z-40 w-full pointer-events-none pt-4 sm:pt-5">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 sm:gap-8 px-5 sm:px-8">
        {/* Zone 1: Barless Brand Wordmark floating directly on Layer 0 */}
        <button
          onClick={onGoHome}
          className="pointer-events-auto text-lg font-semibold tracking-tight text-neutral-950 dark:text-[#eef3f8] hover:opacity-80 transition-opacity whitespace-nowrap shrink-0 px-1 py-1"
          aria-label="Pharol Home"
        >
          Pharol
        </button>

        {/* Zone 2 (Desktop): Barless floating category links — only active tab wears a glass pill */}
        <nav
          className="pointer-events-auto hidden md:flex items-center gap-1.5"
          aria-label="Search Categories"
        >
          {categories.map((cat) => {
            const active = currentCategory === cat.id;
            return (
              <button
                key={cat.id}
                onClick={() => onSelectCategory(cat.id)}
                className={`squircle-sm px-4 py-2 text-[0.9375rem] font-medium whitespace-nowrap shrink-0 transition-all ${
                  active
                    ? 'optical-nav-pill-active text-neutral-950 dark:text-white'
                    : 'text-neutral-600 hover:text-neutral-950 hover:bg-neutral-900/5 dark:text-neutral-400 dark:hover:text-white dark:hover:bg-white/[0.05]'
                }`}
                aria-current={active ? 'page' : undefined}
              >
                {cat.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Minimal floating liquid utility triggers on Layer 0 */}
        <div className="pointer-events-auto flex items-center gap-2.5 shrink-0">
          <div className="relative flex items-center squircle-sm optical-nav-pill px-3.5 py-2 text-sm text-neutral-700 dark:text-neutral-200">
            <Globe
              className="h-4 w-4 text-neutral-500 dark:text-neutral-300 shrink-0 mr-2"
              aria-hidden="true"
            />
            <select
              value={region}
              onChange={(e) => onChangeRegion(e.target.value as SearchRegion)}
              aria-label="Search Region"
              title="Country & language targeting (Auto detects query/browser locale)"
              className="bg-transparent pr-1 text-sm font-medium text-neutral-800 dark:text-neutral-100 focus:outline-none cursor-pointer"
            >
              {REGION_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id} className="bg-white dark:bg-[#040507]">
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <button
            onClick={onOpenPrivacyModal}
            className="flex items-center gap-2 squircle-sm optical-nav-pill px-3.5 py-2 text-sm font-medium text-neutral-700 hover:text-neutral-950 dark:text-neutral-200 dark:hover:text-white whitespace-nowrap shrink-0"
            title="Settings, Privacy, API Keys & MCP"
            aria-label="Settings"
          >
            <Settings className="h-4 w-4" />
            <span className="hidden sm:inline">Settings</span>
          </button>

          <button
            onClick={onToggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} mode`}
            className="flex min-h-9 min-w-9 items-center justify-center squircle-sm optical-nav-pill text-neutral-700 dark:text-neutral-200 shrink-0"
          >
            {theme === 'dark' ? <Sun className="h-[1.125rem] w-[1.125rem]" /> : <Moon className="h-[1.125rem] w-[1.125rem]" />}
          </button>
        </div>
      </div>

      {/* Mobile Barless Category Rail (< md): compact horizontal scroll directly on Layer 0 */}
      <nav
        className="pointer-events-auto flex md:hidden items-center gap-2 px-5 pt-3 pb-1 overflow-x-auto scrollbar-none"
        aria-label="Mobile Search Categories"
      >
        {categories.map((cat) => {
          const active = currentCategory === cat.id;
          return (
            <button
              key={cat.id}
              onClick={() => onSelectCategory(cat.id)}
              className={`squircle-xs px-3.5 py-1.5 text-sm font-medium whitespace-nowrap shrink-0 transition-all ${
                active
                  ? 'optical-nav-pill-active text-neutral-950 dark:text-white'
                  : 'text-neutral-600 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white'
              }`}
              aria-current={active ? 'page' : undefined}
            >
              {cat.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
