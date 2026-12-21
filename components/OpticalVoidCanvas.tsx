'use client';

import React, { useId } from 'react';
import { SearchCategory } from '@/lib/search-types';

interface OpticalVoidCanvasProps {
  /** True only during active searching/synthesis transitions; stays 100% still at rest. */
  active?: boolean;
  /** Active search category; 'all' (and homepage) stays at the balanced untouched default. */
  category?: SearchCategory;
}

interface CategoryFocusPreset {
  tx: string;
  ty: string;
  rot: string;
  scale: number;
  sapphire: number;
  amber: number;
  jade: number;
  coral: number;
  arc: number;
}

/**
 * Per-category optical camera presets.
 * - 'all' (homepage & All results): strictly neutral identity transform and balanced 4-hue light.
 * - Verticals: gentle one-shot pan + rotation focusing on one dominant mineral hue, settling
 *   immediately back to 100% stillness while preserving >= 80% deep #040507 void.
 */
const CATEGORY_FOCUS_PRESETS: Record<SearchCategory, CategoryFocusPreset> = {
  all: {
    tx: '0%',
    ty: '0%',
    rot: '0deg',
    scale: 1,
    sapphire: 1,
    amber: 1,
    jade: 1,
    coral: 1,
    arc: 1,
  },
  images: {
    // Solar Amber golden-hour focus
    tx: '-9%',
    ty: '4%',
    rot: '10deg',
    scale: 1.08,
    sapphire: 0.14,
    amber: 1,
    jade: 0.16,
    coral: 0.22,
    arc: 0.68,
  },
  videos: {
    // Rose Coral cinema spotlight
    tx: '-13%',
    ty: '-10%',
    rot: '-12deg',
    scale: 1.08,
    sapphire: 0.12,
    amber: 0.22,
    jade: 0.12,
    coral: 1,
    arc: 0.62,
  },
  news: {
    // Cerulean Sapphire international wire focus
    tx: '9%',
    ty: '3%',
    rot: '-9deg',
    scale: 1.08,
    sapphire: 1,
    amber: 0.18,
    jade: 0.16,
    coral: 0.12,
    arc: 0.72,
  },
  code: {
    // Jade Emerald developer beam focus
    tx: '10%',
    ty: '-7%',
    rot: '12deg',
    scale: 1.08,
    sapphire: 0.18,
    amber: 0.12,
    jade: 1,
    coral: 0.12,
    arc: 0.66,
  },
  science: {
    // Deep Sapphire + Jade observatory prism focus
    tx: '6%',
    ty: '-3%',
    rot: '-15deg',
    scale: 1.08,
    sapphire: 0.95,
    amber: 0.12,
    jade: 0.9,
    coral: 0.12,
    arc: 0.78,
  },
};

/**
 * Shared crisp Layer 0 geometric SVG composition (zero pre-blur, strictly still at rest).
 *
 * Preserves ~82%+ untouched #040507 obsidian void pierced by slender, multi-chromatic
 * mineral light shafts (cerulean sapphire, solar amber, jade emerald, and rose coral)
 * plus a single partial Fresnel arc—creating unmistakable refraction contrast across
 * frosted Layer 2 panes and clear Layer 2B apertures without filling the void.
 *
 * Uses per-instance gradient IDs so Layer 0 and the seamless top scroll occluder can
 * render pixel-aligned copies without duplicate DOM IDs.
 */
function OpticalVoidSvg({ active = false, category = 'all' }: OpticalVoidCanvasProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const preset = CATEGORY_FOCUS_PRESETS[category] ?? CATEGORY_FOCUS_PRESETS.all;
  const effectiveScale = active ? Number((preset.scale * 1.014).toFixed(3)) : preset.scale;

  const isAmberDominant = category === 'images';
  const isCoralDominant = category === 'videos';
  const isSapphireDominant = category === 'news' || category === 'science';
  const isJadeDominant = category === 'code' || category === 'science';

  const stageStyle = {
    '--void-tx': preset.tx,
    '--void-ty': preset.ty,
    '--void-rot': preset.rot,
    '--void-scale': String(effectiveScale),
  } as React.CSSProperties;

  return (
    <svg
      viewBox="0 0 1440 960"
      preserveAspectRatio="xMidYMid slice"
      style={stageStyle}
      className={`optical-void-stage h-full w-full ${active ? 'opacity-100' : 'opacity-95'}`}
    >
      <defs>
        {/* Dark mode: expanded 4-hue mineral spectrum on slender precision shafts */}
        {/* 1. Cerulean Sapphire — upper-left architectural shaft */}
        <linearGradient id={`${uid}-shaft-sapphire-dark`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop
            offset="0%"
            stopColor="#38bdf8"
            stopOpacity={isSapphireDominant ? (active ? '0.44' : '0.38') : active ? '0.36' : '0.29'}
          />
          <stop
            offset="48%"
            stopColor="#2563eb"
            stopOpacity={isSapphireDominant ? '0.24' : active ? '0.20' : '0.15'}
          />
          <stop offset="100%" stopColor="#1d4ed8" stopOpacity="0" />
        </linearGradient>

        {/* 2. Solar Amber / Lighthouse Copper — diagonal warm counter-beam */}
        <linearGradient id={`${uid}-shaft-amber-dark`} x1="100%" y1="0%" x2="0%" y2="100%">
          <stop
            offset="0%"
            stopColor="#fbbf24"
            stopOpacity={isAmberDominant ? (active ? '0.44' : '0.38') : active ? '0.34' : '0.27'}
          />
          <stop
            offset="46%"
            stopColor="#f97316"
            stopOpacity={isAmberDominant ? '0.24' : active ? '0.19' : '0.14'}
          />
          <stop offset="100%" stopColor="#c2410c" stopOpacity="0" />
        </linearGradient>

        {/* 3. Jade Emerald — slender lower-left / center-left prismatic ribbon */}
        <linearGradient id={`${uid}-ribbon-jade-dark`} x1="0%" y1="100%" x2="100%" y2="0%">
          <stop
            offset="0%"
            stopColor="#34d399"
            stopOpacity={isJadeDominant ? (active ? '0.42' : '0.35') : active ? '0.30' : '0.24'}
          />
          <stop
            offset="55%"
            stopColor="#0d9488"
            stopOpacity={isJadeDominant ? '0.22' : active ? '0.15' : '0.11'}
          />
          <stop offset="100%" stopColor="#0f766e" stopOpacity="0" />
        </linearGradient>

        {/* 4. Rose Coral — razor-thin spectral blade on right quadrant */}
        <linearGradient id={`${uid}-blade-coral-dark`} x1="100%" y1="100%" x2="0%" y2="0%">
          <stop
            offset="0%"
            stopColor="#fb7185"
            stopOpacity={isCoralDominant ? (active ? '0.45' : '0.39') : active ? '0.32' : '0.25'}
          />
          <stop
            offset="52%"
            stopColor="#e11d48"
            stopOpacity={isCoralDominant ? '0.24' : active ? '0.15' : '0.11'}
          />
          <stop offset="100%" stopColor="#9f1239" stopOpacity="0" />
        </linearGradient>

        {/* Specular hairline edge gradients */}
        <linearGradient id={`${uid}-edge-sapphire-dark`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#bae6fd" stopOpacity={isSapphireDominant ? '0.68' : '0.55'} />
          <stop offset="55%" stopColor="#38bdf8" stopOpacity="0.24" />
          <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
        </linearGradient>

        <linearGradient id={`${uid}-edge-amber-dark`} x1="100%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#fde68a" stopOpacity={isAmberDominant ? '0.68' : '0.52'} />
          <stop offset="52%" stopColor="#f59e0b" stopOpacity="0.24" />
          <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
        </linearGradient>

        <linearGradient id={`${uid}-edge-jade-dark`} x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#a7f3d0" stopOpacity={isJadeDominant ? '0.64' : '0.46'} />
          <stop offset="60%" stopColor="#10b981" stopOpacity="0.20" />
          <stop offset="100%" stopColor="#10b981" stopOpacity="0" />
        </linearGradient>

        <linearGradient id={`${uid}-edge-coral-dark`} x1="100%" y1="100%" x2="0%" y2="0%">
          <stop offset="0%" stopColor="#fecdd3" stopOpacity={isCoralDominant ? '0.66' : '0.46'} />
          <stop offset="55%" stopColor="#fb7185" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#fb7185" stopOpacity="0" />
        </linearGradient>

        <linearGradient id={`${uid}-arc-fresnel-dark`} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#38bdf8" stopOpacity="0" />
          <stop offset="28%" stopColor="#bae6fd" stopOpacity={active ? '0.28' : '0.20'} />
          <stop offset="58%" stopColor="#fde68a" stopOpacity={active ? '0.26' : '0.18'} />
          <stop offset="82%" stopColor="#fda4af" stopOpacity={active ? '0.20' : '0.13'} />
          <stop offset="100%" stopColor="#fb7185" stopOpacity="0" />
        </linearGradient>

        {/* Light mode: crisp daylight mineral shafts */}
        <linearGradient id={`${uid}-shaft-sapphire-light`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#0284c7" stopOpacity={isSapphireDominant ? '0.28' : '0.22'} />
          <stop offset="52%" stopColor="#2563eb" stopOpacity="0.11" />
          <stop offset="100%" stopColor="#2563eb" stopOpacity="0" />
        </linearGradient>

        <linearGradient id={`${uid}-shaft-amber-light`} x1="100%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#d97706" stopOpacity={isAmberDominant ? '0.26' : '0.20'} />
          <stop offset="50%" stopColor="#ea580c" stopOpacity="0.10" />
          <stop offset="100%" stopColor="#ea580c" stopOpacity="0" />
        </linearGradient>

        <linearGradient id={`${uid}-ribbon-jade-light`} x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#059669" stopOpacity={isJadeDominant ? '0.25' : '0.18'} />
          <stop offset="58%" stopColor="#0d9488" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#0d9488" stopOpacity="0" />
        </linearGradient>

        <linearGradient id={`${uid}-blade-coral-light`} x1="100%" y1="100%" x2="0%" y2="0%">
          <stop offset="0%" stopColor="#e11d48" stopOpacity={isCoralDominant ? '0.24' : '0.16'} />
          <stop offset="55%" stopColor="#f43f5e" stopOpacity="0.07" />
          <stop offset="100%" stopColor="#f43f5e" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Dark-mode slender prismatic shafts piercing vast #040507 obsidian void */}
      <g className="hidden dark:block">
        {/* 1. Sapphire primary shaft (extended bleed past viewport edges for clean pan/rotation) */}
        <g className="optical-void-beam" style={{ opacity: preset.sapphire }}>
          <polygon
            points="126,-200 202,-200 638,960 592,960"
            fill={`url(#${uid}-shaft-sapphire-dark)`}
          />
          <line
            x1="202"
            y1="-200"
            x2="638"
            y2="960"
            stroke={`url(#${uid}-edge-sapphire-dark)`}
            strokeWidth="1.25"
          />
        </g>

        {/* 2. Solar Amber lighthouse beam (extended upper-right bleed) */}
        <g className="optical-void-beam" style={{ opacity: preset.amber }}>
          <polygon
            points="1282,-200 1348,-200 816,850 784,850"
            fill={`url(#${uid}-shaft-amber-dark)`}
          />
          <line
            x1="1282"
            y1="-200"
            x2="784"
            y2="850"
            stroke={`url(#${uid}-edge-amber-dark)`}
            strokeWidth="1.25"
          />
        </g>

        {/* 3. Jade Emerald lower-left prismatic ribbon (extended left bleed) */}
        <g className="optical-void-beam" style={{ opacity: preset.jade }}>
          <polygon
            points="-220,852 680,485 696,515 -220,894"
            fill={`url(#${uid}-ribbon-jade-dark)`}
          />
          <line
            x1="-220"
            y1="852"
            x2="680"
            y2="485"
            stroke={`url(#${uid}-edge-jade-dark)`}
            strokeWidth="1.15"
          />
        </g>

        {/* 4. Rose Coral right-flank spectral blade (extended right/bottom bleed) */}
        <g className="optical-void-beam" style={{ opacity: preset.coral }}>
          <polygon
            points="1660,404 1660,440 830,1115 796,1115"
            fill={`url(#${uid}-blade-coral-dark)`}
          />
          <line
            x1="1660"
            y1="404"
            x2="796"
            y2="1115"
            stroke={`url(#${uid}-edge-coral-dark)`}
            strokeWidth="1.15"
          />
        </g>

        {/* Single quiet Fresnel horizon arc sweeping behind the search dock */}
        <path
          d="M 270 325 A 540 540 0 0 1 1170 325"
          fill="none"
          stroke={`url(#${uid}-arc-fresnel-dark)`}
          strokeWidth="1.15"
          className="optical-void-beam"
          style={{ opacity: preset.arc }}
        />
      </g>

      {/* Light-mode matching slender geometric composition */}
      <g className="block dark:hidden">
        <g className="optical-void-beam" style={{ opacity: preset.sapphire }}>
          <polygon
            points="126,-200 202,-200 638,960 592,960"
            fill={`url(#${uid}-shaft-sapphire-light)`}
          />
          <line
            x1="202"
            y1="-200"
            x2="638"
            y2="960"
            stroke="#0284c7"
            strokeOpacity="0.24"
            strokeWidth="1"
          />
        </g>

        <g className="optical-void-beam" style={{ opacity: preset.amber }}>
          <polygon
            points="1282,-200 1348,-200 816,850 784,850"
            fill={`url(#${uid}-shaft-amber-light)`}
          />
          <line
            x1="1282"
            y1="-200"
            x2="784"
            y2="850"
            stroke="#d97706"
            strokeOpacity="0.22"
            strokeWidth="1"
          />
        </g>

        <g className="optical-void-beam" style={{ opacity: preset.jade }}>
          <polygon
            points="-220,852 680,485 696,515 -220,894"
            fill={`url(#${uid}-ribbon-jade-light)`}
          />
        </g>

        <g className="optical-void-beam" style={{ opacity: preset.coral }}>
          <polygon
            points="1660,404 1660,440 830,1115 796,1115"
            fill={`url(#${uid}-blade-coral-light)`}
          />
        </g>

        <path
          d="M 270 325 A 540 540 0 0 1 1170 325"
          fill="none"
          stroke="#0284c7"
          strokeOpacity="0.16"
          strokeWidth="1"
          className="optical-void-beam"
          style={{ opacity: preset.arc }}
        />
      </g>
    </svg>
  );
}

/**
 * Layer 0 — OLED Void (#040507) & Crisp, Zero-Pre-Blur Geometric Light.
 */
export function OpticalVoidCanvas({ active = false, category = 'all' }: OpticalVoidCanvasProps) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 h-dvh w-screen overflow-hidden select-none"
    >
      <OpticalVoidSvg active={active} category={category} />
    </div>
  );
}

/**
 * Invisible Top-Bar Scroll Occluder (z-30, between scrolling content z-10 and floating Navbar z-40).
 *
 * Paints a pixel-identical top slice of Layer 0 (void + crisp geometric light) with a smooth
 * bottom alpha fade. Completely invisible at rest (zero bar, zero seam), while scrolled text
 * and cards cleanly vanish behind the invisible top navigation zone.
 */
export function OpticalTopMask({ active = false, category = 'all' }: OpticalVoidCanvasProps) {
  return (
    <div
      aria-hidden="true"
      className="optical-top-occluder pointer-events-none fixed inset-x-0 top-0 z-30 h-[136px] md:h-[104px] overflow-hidden select-none"
    >
      <div className="absolute top-0 left-0 h-dvh w-screen bg-[var(--void)]">
        <OpticalVoidSvg active={active} category={category} />
      </div>
    </div>
  );
}
