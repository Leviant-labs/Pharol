'use client';

import React, { useId, useLayoutEffect, useRef } from 'react';

interface OpticalGlassPaneProps extends React.HTMLAttributes<HTMLDivElement> {
  as?: 'div' | 'section' | 'main' | 'aside';
  /** Visual variant for the sibling frosted layer */
  variant?: 'frosted' | 'reader' | 'liquid';
  /** Adds directional iridescent specular edge accent */
  iridescent?: boolean;
  /** Optional className applied to the inner content wrapper */
  contentClassName?: string;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Layer 2 — Elevated Frosted Workspace with Sibling Frost Layer + Dynamic SVG <mask>.
 *
 * Any descendant rendered with `<OpticalAperture>` (or `data-optical-aperture="true"`)
 * punches a clean `rx` hole through `.pane-frost` via direct DOM refs synced with
 * `requestAnimationFrame`, `ResizeObserver`, and `MutationObserver` (zero React re-renders).
 * This allows Layer 0 crisp geometric light to peek cleanly into recessed apertures
 * while the surrounding pane softly blurs Layer 0.
 */
export function OpticalGlassPane({
  as = 'div',
  variant = 'frosted',
  iridescent = false,
  className = '',
  contentClassName = '',
  children,
  ...rest
}: OpticalGlassPaneProps) {
  const rawId = useId();
  const maskId = `optical-mask-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const paneRef = useRef<HTMLDivElement | null>(null);
  const frostRef = useRef<HTMLDivElement | null>(null);
  const maskRef = useRef<SVGMaskElement | null>(null);
  const bgRectRef = useRef<SVGRectElement | null>(null);
  const holesGroupRef = useRef<SVGGElement | null>(null);

  useLayoutEffect(() => {
    const pane = paneRef.current;
    const frost = frostRef.current;
    const mask = maskRef.current;
    const bgRect = bgRectRef.current;
    const holesGroup = holesGroupRef.current;
    if (!pane || !frost || !mask || !bgRect || !holesGroup) return;

    let rafId = 0;

    const syncMask = () => {
      rafId = 0;
      const paneRect = pane.getBoundingClientRect();
      const width = Math.max(0, paneRect.width);
      const height = Math.max(0, paneRect.height);

      // Find all apertures owned by this pane (skip any nested inside a child OpticalGlassPane)
      const candidates = pane.querySelectorAll<HTMLElement>('[data-optical-aperture="true"]');
      const apertures: HTMLElement[] = [];
      candidates.forEach((el) => {
        if (el.closest('[data-optical-pane="true"]') === pane) {
          apertures.push(el);
        }
      });

      if (apertures.length === 0 || width === 0 || height === 0) {
        frost.style.maskImage = '';
        frost.style.webkitMaskImage = '';
        while (holesGroup.firstChild) {
          holesGroup.removeChild(holesGroup.firstChild);
        }
        return;
      }

      const wStr = String(width);
      const hStr = String(height);
      mask.setAttribute('x', '0');
      mask.setAttribute('y', '0');
      mask.setAttribute('width', wStr);
      mask.setAttribute('height', hStr);
      bgRect.setAttribute('width', wStr);
      bgRect.setAttribute('height', hStr);

      // Reuse SVG <rect> nodes to avoid GC churn
      while (holesGroup.childNodes.length > apertures.length) {
        holesGroup.removeChild(holesGroup.lastChild!);
      }
      while (holesGroup.childNodes.length < apertures.length) {
        const rect = document.createElementNS(SVG_NS, 'rect');
        rect.setAttribute('fill', 'black');
        holesGroup.appendChild(rect);
      }

      apertures.forEach((el, idx) => {
        const elRect = el.getBoundingClientRect();
        const rect = holesGroup.childNodes[idx] as SVGRectElement;
        const x = elRect.left - paneRect.left;
        const y = elRect.top - paneRect.top;
        const explicitRadius = el.dataset.apertureRadius;
        let radius = explicitRadius ? Number.parseFloat(explicitRadius) : Number.NaN;
        if (Number.isNaN(radius)) {
          const computed = window.getComputedStyle(el).borderTopLeftRadius;
          radius = Number.parseFloat(computed) || 12;
        }
        const rx = String(Math.max(0, Math.min(radius, elRect.width / 2, elRect.height / 2)));

        rect.setAttribute('x', String(x));
        rect.setAttribute('y', String(y));
        rect.setAttribute('width', String(Math.max(0, elRect.width)));
        rect.setAttribute('height', String(Math.max(0, elRect.height)));
        rect.setAttribute('rx', rx);
        rect.setAttribute('ry', rx);
      });

      const maskUrl = `url(#${maskId})`;
      if (frost.style.maskImage !== maskUrl) {
        frost.style.maskImage = maskUrl;
        frost.style.webkitMaskImage = maskUrl;
      }
    };

    const scheduleSync = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(syncMask);
      }
    };

    // Synchronous initial pass before first paint
    syncMask();

    const resizeObserver = new ResizeObserver(scheduleSync);
    resizeObserver.observe(pane);

    const observeApertures = () => {
      pane.querySelectorAll<HTMLElement>('[data-optical-aperture="true"]').forEach((el) => {
        if (el.closest('[data-optical-pane="true"]') === pane) {
          resizeObserver.observe(el);
        }
      });
    };
    observeApertures();

    const mutationObserver = new MutationObserver(() => {
      observeApertures();
      scheduleSync();
    });
    mutationObserver.observe(pane, { childList: true, subtree: true, attributes: false });

    // Capture scroll events from any inner scroll container (e.g. ReaderModeModal)
    pane.addEventListener('scroll', scheduleSync, { passive: true, capture: true });
    window.addEventListener('resize', scheduleSync, { passive: true });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      pane.removeEventListener('scroll', scheduleSync, { capture: true });
      window.removeEventListener('resize', scheduleSync);
    };
  }, [maskId]);

  const frostVariantClass =
    variant === 'reader'
      ? 'pane-frost-reader'
      : variant === 'liquid'
        ? 'pane-frost-liquid'
        : 'pane-frost-standard';

  const Tag = as;

  return (
    <Tag
      ref={paneRef as React.RefObject<HTMLDivElement>}
      data-optical-pane="true"
      className={`optical-pane relative squircle-xl ${
        iridescent ? 'pharol-liquid-iridescent' : ''
      } ${className}`}
      {...rest}
    >
      <svg
        width="0"
        height="0"
        aria-hidden="true"
        className="pointer-events-none absolute h-0 w-0 overflow-hidden"
      >
        <defs>
          <mask ref={maskRef} id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width="0" height="0">
            <rect ref={bgRectRef} x="0" y="0" width="0" height="0" fill="white" />
            <g ref={holesGroupRef} />
          </mask>
        </defs>
      </svg>

      <div
        ref={frostRef}
        aria-hidden="true"
        className={`pane-frost ${frostVariantClass} pointer-events-none absolute inset-0 rounded-[inherit]`}
      />

      <div className={`pane-scroll relative z-10 ${contentClassName}`}>{children}</div>
    </Tag>
  );
}

interface OpticalApertureProps extends React.HTMLAttributes<HTMLDivElement> {
  /** 'text' uses ~68% smoked veil for dense prose/code; 'display' uses ~54% veil for hero metrics/answers */
  density?: 'text' | 'display';
  /** Explicit SVG mask corner radius in px (defaults to computed border-radius / 12px) */
  radius?: number;
}

/**
 * Layer 2B — Recessed Optical Aperture ("Window Into Layer 0").
 *
 * Zero backdrop-filter so Layer 0 sharp geometric light peeks cleanly through
 * the carved hole behind a calm smoked veil and inverted recessed bevel.
 */
export function OpticalAperture({
  density = 'text',
  radius,
  className = '',
  children,
  ...rest
}: OpticalApertureProps) {
  return (
    <div
      data-optical-aperture="true"
      data-aperture-radius={radius !== undefined ? String(radius) : undefined}
      className={`optical-aperture ${
        density === 'display' ? 'optical-aperture-display' : 'optical-aperture-text'
      } squircle-md ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}
