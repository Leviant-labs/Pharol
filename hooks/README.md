# Hooks

## Overview
Client-side React hooks for responsive UI state detection across the Pharol frontend.

## Interface
- `[use-mobile.ts:useIsMobile]` — Exported React hook `useIsMobile(): boolean` returning whether the current viewport width is below the mobile breakpoint.

## Invariants
- `[use-mobile.ts:MOBILE_BREAKPOINT]` — Mobile breakpoint threshold is fixed at `768`px (`window.innerWidth < MOBILE_BREAKPOINT`, media query `(max-width: 767px)`).
- `[use-mobile.ts:useIsMobile]` — Initial state defaults to `false` when `typeof window === "undefined"`.

## Side Effects
- `[use-mobile.ts:useIsMobile]` — Registers a `change` event listener on `window.matchMedia('(max-width: 767px)')` inside `React.useEffect` and removes it on unmount.

## Verification
- Run: `npm test`
