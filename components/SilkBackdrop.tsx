'use client';

import React, { useEffect, useId, useRef } from 'react';
import { ColorTheme, CustomPalette, SearchCategory } from '@/lib/search-types';

interface SilkBackdropProps {
  /** True only during active searching/synthesis transitions; stays 100% still at rest. */
  active?: boolean;
  /** Active search category; 'all' (and homepage) stays at the balanced untouched default. */
  category?: SearchCategory;
  /** Active accent tone palette from Settings & Privacy. */
  palette?: ColorTheme;
  /** Optional per-palette color overrides edited by the user. */
  customColors?: CustomPalette | null;
}

interface SilkPalette {
  planeA: string;
  planeAMid: string;
  ridgeA: string;
  ridgeAFade: string;
  planeB: string;
  planeBMid: string;
  ridgeB: string;
  ridgeBFade: string;
  poolC: string;
  poolD: string;
}

const SILK_PALETTES: Record<ColorTheme, SilkPalette> = {
  // Neutral Slate: restrained obsidian graphite & cool silver
  slate: { planeA: '#94a3b8', planeAMid: '#1e293b', ridgeA: '#e2e8f0', ridgeAFade: '#64748b', planeB: '#64748b', planeBMid: '#0f172a', ridgeB: '#cbd5e1', ridgeBFade: '#475569', poolC: '#475569', poolD: '#334155' },
  // Deep Cobalt: electric sapphire + deep indigo + cyan
  blue: { planeA: '#38bdf8', planeAMid: '#1e3a8a', ridgeA: '#bae6fd', ridgeAFade: '#60a5fa', planeB: '#818cf8', planeBMid: '#312e81', ridgeB: '#c7d2fe', ridgeBFade: '#6366f1', poolC: '#06b6d4', poolD: '#3b82f6' },
  // Forest Sage: jade emerald + warm ochre + olive
  green: { planeA: '#34d399', planeAMid: '#064e3b', ridgeA: '#a7f3d0', ridgeAFade: '#10b981', planeB: '#d4a056', planeBMid: '#5c4322', ridgeB: '#fde68a', ridgeBFade: '#a3b18a', poolC: '#059669', poolD: '#84cc16' },
  // Google Spectrum: unmistakable Blue, Red, Yellow, Green quadrant glow
  google: { planeA: '#4285f4', planeAMid: '#174ea6', ridgeA: '#8ab4f8', ridgeAFade: '#34a853', planeB: '#ea4335', planeBMid: '#8c1d18', ridgeB: '#fbbc05', ridgeBFade: '#ea4335', poolC: '#34a853', poolD: '#fbbc05' },
  // Amber Rose: coral + amber + deep indigo
  sunset: { planeA: '#fb7185', planeAMid: '#6b1d30', ridgeA: '#fecdd3', ridgeAFade: '#f43f5e', planeB: '#fbbf24', planeBMid: '#7c2d12', ridgeB: '#fde68a', ridgeBFade: '#ea580c', poolC: '#6366f1', poolD: '#f97316' },
};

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
 * Silk Glass Layer 0 — two broad, low-luminance bezier silk planes with a soft leading-edge
 * ridge (~1.6px), two quiet off-center mineral corner pools and an outer vignette over the
 * #040507 obsidian canvas. Keeps the four Pharol accents (sapphire, amber, jade, coral);
 * category presets still pan/rotate once and settle back to stillness.
 *
 * Uses per-instance gradient IDs so Layer 0 and the top occluder can render pixel-aligned
 * copies without duplicate DOM IDs.
 */
function SilkSvg({ active = false, category = 'all', palette = 'slate', customColors }: SilkBackdropProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const preset = CATEGORY_FOCUS_PRESETS[category] ?? CATEGORY_FOCUS_PRESETS.all;
  const basePal = SILK_PALETTES[palette] ?? SILK_PALETTES.slate;
  const pal: SilkPalette = customColors
    ? {
        ...basePal,
        planeA: customColors.planeA,
        planeAMid: customColors.planeA,
        ridgeA: customColors.planeA,
        ridgeAFade: customColors.poolC,
        planeB: customColors.planeB,
        planeBMid: customColors.planeB,
        ridgeB: customColors.planeB,
        ridgeBFade: customColors.poolD,
        poolC: customColors.poolC,
        poolD: customColors.poolD,
      }
    : basePal;
  const effectiveScale = active ? Number((preset.scale * 1.014).toFixed(3)) : preset.scale;
  const boost = active ? 1.15 : 1;

  const stageStyle = {
    '--void-tx': preset.tx,
    '--void-ty': preset.ty,
    '--void-rot': preset.rot,
    '--void-scale': String(effectiveScale),
  } as React.CSSProperties;

  const o = (v: number) => String(Number((v * boost).toFixed(3)));

  // Silk plane A (sapphire): low-luminance sweeping fold rising gently from lower-left
  const planeA =
    'M -240 690 C 180 510, 560 720, 960 520 C 1220 390, 1460 350, 1700 410 L 1700 1200 L -240 1200 Z';
  const ridgeA = 'M -240 690 C 180 510, 560 720, 960 520 C 1220 390, 1460 350, 1700 410';
  // Silk plane B (amber): quiet counter-fold draping near the upper edge (does not collide harshly with A)
  const planeB =
    'M -240 210 C 200 320, 620 70, 1060 220 C 1300 300, 1500 220, 1700 150 L 1700 -240 L -240 -240 Z';
  const ridgeB = 'M -240 210 C 200 320, 620 70, 1060 220 C 1300 300, 1500 220, 1700 150';

  return (
    <svg
      viewBox="0 0 1440 960"
      preserveAspectRatio="xMidYMid slice"
      style={stageStyle}
      className={`silk-stage h-full w-full ${active ? 'opacity-100' : 'opacity-95'}`}
    >
      <defs>
        {/* Subtle organic silk grain texture */}
        <filter id={`${uid}-grain`} x="0%" y="0%" width="100%" height="100%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.78"
            numOctaves="2"
            stitchTiles="stitch"
            result="noise"
          />
          <feColorMatrix
            type="saturate"
            values="0"
            in="noise"
            result="mono"
          />
        </filter>

        {/* Soft blur for feathered silk ridges (removes rigid vector edges) */}
        <filter id={`${uid}-ridge-soft`} x="-10%" y="-40%" width="120%" height="180%">
          <feGaussianBlur stdDeviation="10" />
        </filter>
        <filter id={`${uid}-plane-soft`} x="-10%" y="-20%" width="120%" height="140%">
          <feGaussianBlur stdDeviation="24" />
        </filter>

        <linearGradient id={`${uid}-plane-sapphire`} x1="15%" y1="0%" x2="35%" y2="85%">
          <stop offset="0%" stopColor={pal.planeA} stopOpacity={o(0.20)} />
          <stop offset="40%" stopColor={pal.planeAMid} stopOpacity={o(0.08)} />
          <stop offset="100%" stopColor="#040507" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${uid}-plane-amber`} x1="25%" y1="100%" x2="60%" y2="10%">
          <stop offset="0%" stopColor={pal.planeB} stopOpacity={o(0.16)} />
          <stop offset="42%" stopColor={pal.planeBMid} stopOpacity={o(0.05)} />
          <stop offset="100%" stopColor="#040507" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${uid}-ridge-sapphire`} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor={pal.ridgeA} stopOpacity="0" />
          <stop offset="32%" stopColor={pal.ridgeA} stopOpacity={o(0.24)} />
          <stop offset="68%" stopColor={pal.ridgeAFade} stopOpacity={o(0.18)} />
          <stop offset="100%" stopColor={pal.ridgeAFade} stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${uid}-ridge-amber`} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor={pal.ridgeB} stopOpacity="0" />
          <stop offset="38%" stopColor={pal.ridgeB} stopOpacity={o(0.2)} />
          <stop offset="72%" stopColor={pal.ridgeBFade} stopOpacity={o(0.12)} />
          <stop offset="100%" stopColor={pal.ridgeBFade} stopOpacity="0" />
        </linearGradient>

        {/* Quiet off-center mineral corner pools (closer & richer on Google Spectrum) */}
        <radialGradient
          id={`${uid}-pool-jade`}
          cx={palette === 'google' ? '18%' : '6%'}
          cy={palette === 'google' ? '82%' : '94%'}
          r={palette === 'google' ? '44%' : '36%'}
        >
          <stop offset="0%" stopColor={pal.poolC} stopOpacity={o(palette === 'google' ? 0.32 : 0.24)} />
          <stop offset="100%" stopColor="#040507" stopOpacity="0" />
        </radialGradient>
        <radialGradient
          id={`${uid}-pool-coral`}
          cx={palette === 'google' ? '82%' : '94%'}
          cy={palette === 'google' ? '18%' : '8%'}
          r={palette === 'google' ? '42%' : '34%'}
        >
          <stop offset="0%" stopColor={pal.poolD} stopOpacity={o(palette === 'google' ? 0.28 : 0.20)} />
          <stop offset="100%" stopColor="#040507" stopOpacity="0" />
        </radialGradient>

        {/* Outer vignette keeping ~75-80% obsidian dark */}
        <radialGradient id={`${uid}-vignette`} cx="50%" cy="46%" r="76%">
          <stop offset="52%" stopColor="#040507" stopOpacity="0" />
          <stop offset="100%" stopColor="#040507" stopOpacity="0.72" />
        </radialGradient>
      </defs>

      <g className="silk-beam" style={{ opacity: preset.jade }}>
        <rect x="-240" y="-240" width="1920" height="1440" fill={`url(#${uid}-pool-jade)`} />
      </g>
      <g className="silk-beam" style={{ opacity: preset.coral }}>
        <rect x="-240" y="-240" width="1920" height="1440" fill={`url(#${uid}-pool-coral)`} />
      </g>

      <g className="silk-beam" style={{ opacity: preset.sapphire }}>
        <path d={planeA} fill={`url(#${uid}-plane-sapphire)`} filter={`url(#${uid}-plane-soft)`} />
        <path d={ridgeA} fill="none" stroke={`url(#${uid}-ridge-sapphire)`} strokeWidth="6" filter={`url(#${uid}-ridge-soft)`} />
        <path d={ridgeA} fill="none" stroke={`url(#${uid}-ridge-sapphire)`} strokeWidth="1.6" opacity="0.55" />
      </g>
      <g className="silk-beam" style={{ opacity: preset.amber }}>
        <path d={planeB} fill={`url(#${uid}-plane-amber)`} filter={`url(#${uid}-plane-soft)`} />
        <path d={ridgeB} fill="none" stroke={`url(#${uid}-ridge-amber)`} strokeWidth="6" filter={`url(#${uid}-ridge-soft)`} />
        <path d={ridgeB} fill="none" stroke={`url(#${uid}-ridge-amber)`} strokeWidth="1.6" opacity="0.5" />
      </g>

      {/* Outer vignette */}
      <rect x="-240" y="-240" width="1920" height="1440" fill={`url(#${uid}-vignette)`} />

      {/* Whisper-subtle silk grain texture across the whole frame */}
      <rect
        x="-240"
        y="-240"
        width="1920"
        height="1440"
        filter={`url(#${uid}-grain)`}
        opacity="0.045"
        style={{ mixBlendMode: 'overlay' }}
      />
    </svg>
  );
}

/**
 * Layer 0 — OLED Void (#040507) & Crisp, Zero-Pre-Blur Geometric Light.
 */
export function SilkBackdrop({ active = false, category = 'all', palette = 'slate', customColors }: SilkBackdropProps) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 h-dvh w-screen overflow-hidden select-none">
      <SilkSvg active={active} category={category} palette={palette} customColors={customColors} />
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
export function SilkOccluder({ active = false, category = 'all', palette = 'slate', customColors }: SilkBackdropProps) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const sync = () => el.style.setProperty('--silk-scroll', String(Math.min(36, Math.max(0, window.scrollY))));
    sync();
    window.addEventListener('scroll', sync, { passive: true });
    return () => window.removeEventListener('scroll', sync);
  }, []);

  return (
    <div
      ref={ref}
      aria-hidden="true"
      className="silk-occluder pointer-events-none fixed inset-x-0 top-0 z-30 h-[136px] md:h-[104px] overflow-hidden select-none"
    >
      <div className="absolute top-0 left-0 h-dvh w-screen bg-[var(--void)]">
        <SilkSvg active={active} category={category} palette={palette} customColors={customColors} />
      </div>
    </div>
  );
}