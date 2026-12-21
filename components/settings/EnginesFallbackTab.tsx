'use client';

import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Sparkles } from 'lucide-react';
import { getProvidersByCategory } from '@/lib/providers/manifest';
import {
  EXECUTION_STRATEGIES,
  PROFILE_PRESETS,
  SELECTION_MODES,
  type ExecutionStrategy,
  type ProfilePresetName,
  type SearchProfile,
  type SelectionMode,
} from '@/lib/search/profile-schema';
import type { SearchCategory } from '@/lib/search-types';
import { OpticalAperture } from '../OpticalGlassPane';

interface EnginesFallbackTabProps {
  profile: SearchProfile;
  onChangeProfile: (next: SearchProfile) => void;
}

const CATEGORIES: Array<{ id: SearchCategory; label: string }> = [
  { id: 'all', label: 'All Web' },
  { id: 'code', label: 'Code & Docs' },
  { id: 'science', label: 'Science' },
  { id: 'news', label: 'News' },
  { id: 'images', label: 'Images' },
  { id: 'videos', label: 'Videos' },
];

const PRESETS: Array<{ id: ProfilePresetName; label: string; hint: string }> = [
  { id: 'balanced', label: 'Balanced (Default)', hint: '1 keyless-first AI slot + signal gating' },
  { id: 'zero-ai', label: 'Zero-AI Deterministic', hint: '0 AI calls across all tabs' },
  { id: 'max-recall', label: 'Max Recall', hint: '2 AI slots on Web + full vertical engines' },
];

export function EnginesFallbackTab({
  profile,
  onChangeProfile,
}: EnginesFallbackTabProps) {
  const [selectedCategory, setSelectedCategory] = useState<SearchCategory>('all');

  const categoryConfig = profile.categories[selectedCategory];
  const aiPool = categoryConfig.aiPool;

  const availableProviders = useMemo(() => {
    const manifestList = getProvidersByCategory(selectedCategory).filter(
      (p) => p.kind !== 'reader'
    );
    // Deduplicate and preserve clean order
    const seen = new Set<string>();
    return manifestList.filter((p) => {
      if (seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    });
  }, [selectedCategory]);

  const applyPreset = (preset: ProfilePresetName) => {
    const cloned = structuredClone(PROFILE_PRESETS[preset]);
    // Preserve custom user news feeds when switching search presets
    cloned.news.customFeeds = structuredClone(profile.news.customFeeds);
    onChangeProfile(cloned);
  };

  const toggleCategoryEngine = (engineId: string) => {
    const prev = categoryConfig.activeEngines;
    const exists = prev.includes(engineId);
    const nextEngines = exists
      ? prev.filter((id) => id !== engineId)
      : [...prev, engineId];

    onChangeProfile({
      ...profile,
      categories: {
        ...profile.categories,
        [selectedCategory]: {
          ...categoryConfig,
          activeEngines: nextEngines,
        },
      },
    });
  };

  const updateGating = (field: 'intentGating' | 'signalGating', value: boolean) => {
    onChangeProfile({
      ...profile,
      categories: {
        ...profile.categories,
        [selectedCategory]: {
          ...categoryConfig,
          [field]: value,
        },
      },
    });
  };

  const updateAiPool = (patch: Partial<NonNullable<typeof aiPool>>) => {
    if (!aiPool) return;
    onChangeProfile({
      ...profile,
      categories: {
        ...profile.categories,
        [selectedCategory]: {
          ...categoryConfig,
          aiPool: {
            ...aiPool,
            ...patch,
          },
        },
      },
    });
  };

  const moveTier1 = (index: number, direction: -1 | 1) => {
    if (!aiPool) return;
    const nextIdx = index + direction;
    if (nextIdx < 0 || nextIdx >= aiPool.tier1Chain.length) return;
    const nextChain = [...aiPool.tier1Chain];
    const [moved] = nextChain.splice(index, 1);
    nextChain.splice(nextIdx, 0, moved);
    updateAiPool({ tier1Chain: nextChain });
  };

  return (
    <div className="space-y-5">
      {/* Quick Presets */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-neutral-900 dark:text-neutral-100">
          <Sparkles className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
          <span>Quick Profiles</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyPreset(preset.id)}
              className="text-left squircle-md pharol-glass-inset p-3 hover:ring-1 hover:ring-sky-400/30 transition-all"
            >
              <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                {preset.label}
              </div>
              <div className="mt-0.5 text-[0.75rem] text-neutral-500 dark:text-neutral-400 leading-snug">
                {preset.hint}
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Category Switcher */}
      <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
        {CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setSelectedCategory(cat.id)}
            className={`squircle-sm px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              selectedCategory === cat.id
                ? 'pharol-liquid-btn'
                : 'pharol-glass-chip text-neutral-700 dark:text-neutral-200'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {/* Category Engines + Signal Gating */}
      <OpticalAperture density="text" className="p-4 space-y-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
              Active Engines — {CATEGORIES.find((c) => c.id === selectedCategory)?.label}
            </h2>
            <span className="font-mono text-[0.75rem] text-neutral-500 dark:text-neutral-400">
              {categoryConfig.activeEngines.length} selected
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
            {availableProviders.map((spec) => {
              const checked = categoryConfig.activeEngines.includes(spec.id);
              return (
                <label
                  key={spec.id}
                  htmlFor={`cat-eng-${selectedCategory}-${spec.id}`}
                  className={`flex items-center gap-2 squircle-xs px-2.5 py-2 text-xs cursor-pointer transition-colors ${
                    checked
                      ? 'pharol-glass-chip text-neutral-950 dark:text-white font-medium'
                      : 'pharol-glass-inset text-neutral-500 dark:text-neutral-400'
                  }`}
                >
                  <input
                    id={`cat-eng-${selectedCategory}-${spec.id}`}
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleCategoryEngine(spec.id)}
                    className="accent-sky-500"
                  />
                  <span className="truncate">{spec.label}</span>
                </label>
              );
            })}
          </div>
        </div>

        {selectedCategory === 'all' && (
          <label
            htmlFor="toggle-intent-gating"
            className="flex items-start gap-2.5 pt-2 border-t border-neutral-900/10 dark:border-white/[0.07] text-xs cursor-pointer"
          >
            <input
              id="toggle-intent-gating"
              type="checkbox"
              checked={Boolean(categoryConfig.intentGating)}
              onChange={(e) => updateGating('intentGating', e.target.checked)}
              className="mt-0.5 accent-sky-500"
            />
            <div>
              <span className="font-medium text-neutral-900 dark:text-neutral-100">
                Intent-Gated Code &amp; Science Expansion
              </span>
              <p className="text-[0.75rem] text-neutral-500 dark:text-neutral-400">
                Run GitHub / Code / Academic pools from All Web only when technical or scholarly intent is detected.
              </p>
            </div>
          </label>
        )}

        {(selectedCategory === 'code' || selectedCategory === 'science') && (
          <label
            htmlFor={`toggle-signal-gating-${selectedCategory}`}
            className="flex items-start gap-2.5 pt-2 border-t border-neutral-900/10 dark:border-white/[0.07] text-xs cursor-pointer"
          >
            <input
              id={`toggle-signal-gating-${selectedCategory}`}
              type="checkbox"
              checked={categoryConfig.signalGating !== false}
              onChange={(e) => updateGating('signalGating', e.target.checked)}
              className="mt-0.5 accent-sky-500"
            />
            <div>
              <span className="font-medium text-neutral-900 dark:text-neutral-100">
                Query Signal Gating
              </span>
              <p className="text-[0.75rem] text-neutral-500 dark:text-neutral-400">
                {selectedCategory === 'code'
                  ? 'Trigger npm, Crates.io, PyPI, and MDN only when matching ecosystem keywords appear in the query.'
                  : 'Trigger Semantic Scholar, INSPIRE-HEP, and HAL only when matching domain or language signals appear.'}
              </p>
            </div>
          </label>
        )}
      </OpticalAperture>

      {/* Keyless-First AI Pool Controls */}
      {aiPool ? (
        <OpticalAperture density="text" className="p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
              AI Pool &amp; Failover Policy ({CATEGORIES.find((c) => c.id === selectedCategory)?.label})
            </h3>
            <span className="font-mono text-[0.75rem] text-neutral-500 dark:text-neutral-400">
              {aiPool.slots === 0 ? 'Disabled' : `${aiPool.slots} active slot${aiPool.slots > 1 ? 's' : ''}`}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="space-y-1">
              <label
                htmlFor="pool-slots"
                className="block font-medium text-neutral-800 dark:text-neutral-200"
              >
                AI Slots
              </label>
              <select
                id="pool-slots"
                value={aiPool.slots}
                onChange={(e) => updateAiPool({ slots: Number(e.target.value) })}
                className="w-full squircle-sm pharol-glass-inset px-2.5 py-2 text-xs text-neutral-900 dark:text-neutral-100"
              >
                <option value={0}>0 (Off)</option>
                <option value={1}>1 (Single Primary)</option>
                <option value={2}>2 (Dual Slot)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="pool-strategy"
                className="block font-medium text-neutral-800 dark:text-neutral-200"
              >
                Credential Strategy
              </label>
              <select
                id="pool-strategy"
                value={aiPool.strategy}
                onChange={(e) => updateAiPool({ strategy: e.target.value as ExecutionStrategy })}
                className="w-full squircle-sm pharol-glass-inset px-2.5 py-2 text-xs text-neutral-900 dark:text-neutral-100"
              >
                {EXECUTION_STRATEGIES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="pool-selection-mode"
                className="block font-medium text-neutral-800 dark:text-neutral-200"
              >
                Selection Mode
              </label>
              <select
                id="pool-selection-mode"
                value={aiPool.selectionMode}
                onChange={(e) => updateAiPool({ selectionMode: e.target.value as SelectionMode })}
                className="w-full squircle-sm pharol-glass-inset px-2.5 py-2 text-xs text-neutral-900 dark:text-neutral-100"
              >
                {SELECTION_MODES.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {selectedCategory === 'all' && (
            <label
              htmlFor="pool-expand-core"
              className="flex items-center gap-2 text-xs cursor-pointer"
            >
              <input
                id="pool-expand-core"
                type="checkbox"
                checked={aiPool.expandOnCoreFailure}
                onChange={(e) => updateAiPool({ expandOnCoreFailure: e.target.checked })}
                className="accent-sky-500"
              />
              <span className="text-neutral-800 dark:text-neutral-200">
                Expand 2nd AI substitute slot ({aiPool.coreFailureSubstitute || 'you'}) if DuckDuckGo fails or cools down
              </span>
            </label>
          )}

          {/* Tier 1 Priority Chain Ordering */}
          <div className="space-y-1.5 pt-2 border-t border-neutral-900/10 dark:border-white/[0.07]">
            <div className="text-xs font-medium text-neutral-800 dark:text-neutral-200">
              Tier-1 Keyless Priority Order
            </div>
            <ol className="space-y-1.5">
              {aiPool.tier1Chain.map((id, index) => (
                <li
                  key={id}
                  className="flex items-center justify-between gap-2 squircle-xs pharol-glass-inset px-3 py-1.5 text-xs"
                >
                  <span className="font-mono text-neutral-900 dark:text-neutral-100">
                    {index + 1}. {id}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={index === 0}
                      aria-label={`Move ${id} up`}
                      onClick={() => moveTier1(index, -1)}
                      className="squircle-xs pharol-glass-chip p-1 disabled:opacity-30"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={index === aiPool.tier1Chain.length - 1}
                      aria-label={`Move ${id} down`}
                      onClick={() => moveTier1(index, 1)}
                      className="squircle-xs pharol-glass-chip p-1 disabled:opacity-30"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </OpticalAperture>
      ) : (
        <div className="squircle-md pharol-glass-inset p-3.5 text-xs text-neutral-500 dark:text-neutral-400">
          Videos runs exclusively against deterministic zero-AI APIs (YouTube &amp; Internet Archive).
        </div>
      )}
    </div>
  );
}
