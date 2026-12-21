'use client';

import React, { useMemo } from 'react';
import { RotateCcw, Sliders } from 'lucide-react';
import { PROVIDER_MANIFEST } from '@/lib/providers/manifest';
import {
  DEFAULT_SEARCH_PROFILE,
  FUSION_METHODS,
  type FusionMethod,
  type SearchProfile,
} from '@/lib/search/profile-schema';
import { OpticalAperture } from '../OpticalGlassPane';

interface RankingFusionTabProps {
  profile: SearchProfile;
  onChangeProfile: (next: SearchProfile) => void;
}

const FUSION_INFO: Record<FusionMethod, { label: string; desc: string }> = {
  rrf: {
    label: 'Reciprocal Rank Fusion (Default)',
    desc: 'Calibrated rank-based fusion weighted by engine authority and host diversity.',
  },
  consensus: {
    label: 'Multi-Engine Consensus',
    desc: 'Strongly rewards URLs corroborated across independent engine families.',
  },
  weighted: {
    label: 'Direct Authority Weighting',
    desc: 'Prioritizes trusted primary engines and calibrated weights over flat RRF ranks.',
  },
  recency: {
    label: 'Recency & Local Wire First',
    desc: 'Emphasizes publication timestamp freshness and regional journalism wires.',
  },
};

export function RankingFusionTab({
  profile,
  onChangeProfile,
}: RankingFusionTabProps) {
  const weightEntries = useMemo(() => {
    const labelMap = new Map<string, string>(
      PROVIDER_MANIFEST.map((p) => [p.id, p.label])
    );
    const ids = Object.keys(DEFAULT_SEARCH_PROFILE.fusion.engineWeights);
    return ids.map((id) => ({
      id,
      label: labelMap.get(id) || id,
      value:
        profile.fusion.engineWeights[id] ??
        DEFAULT_SEARCH_PROFILE.fusion.engineWeights[id] ??
        1.0,
      defaultValue: DEFAULT_SEARCH_PROFILE.fusion.engineWeights[id] ?? 1.0,
    }));
  }, [profile.fusion.engineWeights]);

  const updateWeight = (engineId: string, weight: number) => {
    const clamped = Math.max(0.1, Math.min(3.0, Math.round(weight * 20) / 20));
    onChangeProfile({
      ...profile,
      fusion: {
        ...profile.fusion,
        engineWeights: {
          ...profile.fusion.engineWeights,
          [engineId]: clamped,
        },
      },
    });
  };

  const resetAllWeights = () => {
    onChangeProfile({
      ...profile,
      fusion: {
        ...profile.fusion,
        rrfK: DEFAULT_SEARCH_PROFILE.fusion.rrfK,
        engineWeights: { ...DEFAULT_SEARCH_PROFILE.fusion.engineWeights },
      },
    });
  };

  return (
    <div className="space-y-5">
      {/* Fusion Method Selector */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-neutral-900 dark:text-neutral-100">
          <Sliders className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
          <span>Fusion Method</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {FUSION_METHODS.map((method) => {
            const active = profile.fusion.method === method;
            return (
              <button
                key={method}
                type="button"
                onClick={() =>
                  onChangeProfile({
                    ...profile,
                    fusion: { ...profile.fusion, method },
                  })
                }
                className={`text-left squircle-md p-3 transition-all ${
                  active
                    ? 'pharol-liquid-btn'
                    : 'pharol-glass-inset text-neutral-700 dark:text-neutral-200 hover:ring-1 hover:ring-sky-400/25'
                }`}
              >
                <div className="text-xs font-semibold">{FUSION_INFO[method].label}</div>
                <div className="mt-0.5 text-[0.75rem] opacity-80 leading-snug">
                  {FUSION_INFO[method].desc}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* RRF K Parameter */}
      <div className="flex flex-wrap items-center justify-between gap-3 squircle-md pharol-glass-inset p-3.5 text-xs">
        <div>
          <label
            htmlFor="fusion-rrf-k"
            className="font-semibold text-neutral-900 dark:text-neutral-100"
          >
            RRF Rank Smoothing Constant (k)
          </label>
          <p className="text-[0.75rem] text-neutral-500 dark:text-neutral-400">
            Lower values sharpen top-rank concentration; higher values flatten rank curves (default 60).
          </p>
        </div>
        <input
          id="fusion-rrf-k"
          type="number"
          min={10}
          max={200}
          step={5}
          value={profile.fusion.rrfK}
          onChange={(e) => {
            const num = Number(e.target.value);
            if (Number.isFinite(num)) {
              onChangeProfile({
                ...profile,
                fusion: { ...profile.fusion, rrfK: Math.max(10, Math.min(200, Math.round(num))) },
              });
            }
          }}
          className="w-24 squircle-sm pharol-glass-inset px-3 py-1.5 text-xs font-mono text-right text-neutral-900 dark:text-neutral-100"
        />
      </div>

      {/* Per-Engine Multiplier Weights */}
      <OpticalAperture density="text" className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
            Engine Authority Weights
          </h2>
          <button
            type="button"
            onClick={resetAllWeights}
            className="inline-flex items-center gap-1 squircle-xs pharol-glass-chip px-2.5 py-1 text-[0.75rem] text-neutral-700 dark:text-neutral-200"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Reset weights</span>
          </button>
        </div>

        <div className="max-h-72 overflow-y-auto optical-scroll pr-1 space-y-2">
          {weightEntries.map((entry) => (
            <div
              key={entry.id}
              className="flex items-center justify-between gap-3 squircle-xs pharol-glass-inset px-3 py-2 text-xs"
            >
              <label
                htmlFor={`weight-${entry.id}`}
                className="min-w-0 flex-1 truncate text-neutral-800 dark:text-neutral-200"
              >
                {entry.label}{' '}
                <span className="font-mono text-[0.6875rem] text-neutral-400">
                  ({entry.id})
                </span>
              </label>

              <div className="flex items-center gap-2 shrink-0">
                <input
                  id={`weight-${entry.id}`}
                  type="range"
                  min={0.1}
                  max={2.5}
                  step={0.05}
                  value={entry.value}
                  onChange={(e) => updateWeight(entry.id, Number(e.target.value))}
                  className="w-24 sm:w-32 accent-sky-500"
                />
                <span className="w-10 text-right font-mono tabular-nums text-neutral-900 dark:text-neutral-100">
                  {entry.value.toFixed(2)}
                </span>
              </div>
            </div>
          ))}
        </div>
      </OpticalAperture>
    </div>
  );
}
