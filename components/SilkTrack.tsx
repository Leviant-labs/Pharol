'use client';

import React, { useLayoutEffect, useRef } from 'react';

interface SilkTrackProps extends React.HTMLAttributes<HTMLDivElement> {
  as?: 'div' | 'nav';
}

/**
 * Frosted capsule track. The frosted surface lives on a sibling `.silk-track-bg` layer and a
 * hole is masked out under the active item (`aria-current="true"` or `aria-selected="true"`),
 * so the active glass control looks straight through the bar into Layer 0.
 */
export function SilkTrack({ as = 'div', className = '', children, ...rest }: SilkTrackProps) {
  const rootRef = useRef<HTMLElement | null>(null);
  const bgRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const bg = bgRef.current;
    if (!root || !bg) return;
    const sync = () => {
      const active = root.querySelector<HTMLElement>('[aria-current="true"],[aria-selected="true"]');
      const r = root.getBoundingClientRect();
      if (!active || r.width === 0) {
        bg.style.maskImage = '';
        bg.style.webkitMaskImage = '';
        return;
      }
      const a = active.getBoundingClientRect();
      const rad = Math.min(a.width, a.height) / 2;
      const svg =
        `<svg xmlns='http://www.w3.org/2000/svg' width='${r.width}' height='${r.height}'>` +
        `<rect width='100%' height='100%' fill='white'/>` +
        `<rect x='${a.left - r.left}' y='${a.top - r.top}' width='${a.width}' height='${a.height}' rx='${rad}' fill='black'/></svg>`;
      const url = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
      bg.style.maskImage = url;
      bg.style.webkitMaskImage = url;
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(root);
    const mo = new MutationObserver(sync);
    mo.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-current', 'aria-selected', 'class'] });
    document.fonts?.ready.then(sync);
    window.addEventListener('resize', sync);
    return () => {
      ro.disconnect();
      mo.disconnect();
      window.removeEventListener('resize', sync);
    };
  }, []);

  const Tag = as as React.ElementType;
  return (
    <Tag ref={rootRef} className={`silk-track ${className}`} {...rest}>
      <div ref={bgRef} aria-hidden="true" className="silk-track-bg" />
      {children}
    </Tag>
  );
}
