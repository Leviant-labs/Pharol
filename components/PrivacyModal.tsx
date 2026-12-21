'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Globe,
  KeyRound,
  Lock,
  Play,
  RotateCcw,
  Rss,
  Settings,
  Sliders,
  SlidersHorizontal,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { clearAllLocalData, clearAllLocalHistory } from '@/lib/local-storage';
import { SEARX_MCP_TOOLS } from '@/lib/mcp-tools';
import { getCapabilitiesEnvMap, getUserConfigFields } from '@/lib/providers/manifest';
import { DEFAULT_SEARCH_PROFILE } from '@/lib/search/profile-schema';
import type {
  ColorTheme,
  ProviderKeyStatus,
  SearchProfile,
} from '@/lib/search-types';
import { OpticalAperture, OpticalGlassPane } from './OpticalGlassPane';
import { EnginesFallbackTab } from './settings/EnginesFallbackTab';
import { KeysQuotasTab, type LiveCooldownSummary } from './settings/KeysQuotasTab';
import { RankingFusionTab } from './settings/RankingFusionTab';
import { RegionFeedsTab } from './settings/RegionFeedsTab';

export type ModalTab = 'privacy' | 'keys' | 'engines' | 'fusion' | 'feeds' | 'mcp';

interface PrivacyModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: ModalTab;
  historyCount: number;
  bookmarksCount: number;
  onDataCleared: () => void;
  colorTheme: ColorTheme;
  onChangeColorTheme: (theme: ColorTheme) => void;
  providerKeyStatus: ProviderKeyStatus;
  providerCookieBytes?: { usedBytes: number; maxBytes: number };
  onProviderKeysUpdated: (
    next: ProviderKeyStatus,
    meta?: { usedBytes: number; maxBytes: number }
  ) => void;
  searchProfile?: SearchProfile;
  onProfileUpdated?: (profile: SearchProfile) => void;
}

interface CapabilitiesPayload {
  envKeysActive: Record<string, boolean>;
  keylessStatus?: LiveCooldownSummary[];
  mcpEndpoint: string;
  openSearchUrl: string;
  searchTemplate: string;
}

const PROFILE_TABS = new Set<ModalTab>(['engines', 'fusion', 'feeds']);

export function PrivacyModal({
  isOpen,
  onClose,
  initialTab = 'privacy',
  historyCount,
  bookmarksCount,
  onDataCleared,
  colorTheme,
  onChangeColorTheme,
  providerKeyStatus,
  providerCookieBytes = { usedBytes: 0, maxBytes: 2500 },
  onProviderKeysUpdated,
  searchProfile,
  onProfileUpdated,
}: PrivacyModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [tabOverride, setTabOverride] = useState<{
    forInitial: ModalTab;
    tab: ModalTab;
  } | null>(null);
  const [clearedMsg, setClearedMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [capabilities, setCapabilities] = useState<CapabilitiesPayload | null>(null);
  const [liveCooldowns, setLiveCooldowns] = useState<LiveCooldownSummary[]>([]);
  const [draftProfile, setDraftProfile] = useState<SearchProfile>(
    searchProfile ?? DEFAULT_SEARCH_PROFILE
  );
  const [profileDirty, setProfileDirty] = useState(false);
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(
    null
  );
  const [mcpTestState, setMcpTestState] = useState<'idle' | 'testing' | 'ok' | 'error'>('idle');
  const [mcpTestMsg, setMcpTestMsg] = useState<string>('');
  const [vaultActive, setVaultActive] = useState<boolean>(false);
  const [keySources, setKeySources] = useState<Record<string, string>>({});

  const activeTab: ModalTab =
    tabOverride && tabOverride.forInitial === initialTab ? tabOverride.tab : initialTab;

  const setActiveTab = (tab: ModalTab) => {
    setTabOverride({ forInitial: initialTab, tab });
  };

  // Keep local draft synced when modal closes or external profile updates while clean
  useEffect(() => {
    if (!profileDirty && searchProfile) {
      setDraftProfile(searchProfile);
    }
  }, [searchProfile, profileDirty]);

  // Native <dialog> modal lifecycle (top layer, inert backdrop, Esc & returnValue hygiene)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen && !dialog.open) {
      dialog.returnValue = '';
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleNativeClose = () => {
      dialog.returnValue = '';
      setTabOverride(null);
      setProfileMsg(null);
      if (isOpen) onClose();
    };

    dialog.addEventListener('close', handleNativeClose);

    // Fallback light dismiss on outside click where `closedBy` is unsupported
    let removeOutsideDismiss = () => {};
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      const onPointerDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onPointerUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e) && dialog.open) {
          dialog.close();
        }
        pressedOutside = false;
      };
      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointerup', onPointerUp);
      removeOutsideDismiss = () => {
        dialog.removeEventListener('pointerdown', onPointerDown);
        dialog.removeEventListener('pointerup', onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleNativeClose);
      removeOutsideDismiss();
    };
  }, [isOpen, onClose]);

  // Fetch config, cookie status, and capabilities when modal opens
  useEffect(() => {
    if (!isOpen) return;
    let active = true;

    fetch('/api/providers', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.configured) return;
        setVaultActive(Boolean(data.vaultActive));
        if (data.sources && typeof data.sources === 'object') {
          setKeySources(data.sources as Record<string, string>);
        }
        const meta =
          typeof data.usedBytes === 'number' && typeof data.maxBytes === 'number'
            ? { usedBytes: data.usedBytes, maxBytes: data.maxBytes }
            : undefined;
        onProviderKeysUpdated(data.configured, meta);
      })
      .catch(() => {});

    fetch('/api/config', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        if (data.profile) {
          setDraftProfile(data.profile);
          setProfileDirty(false);
        }
        if (Array.isArray(data.liveCooldowns)) {
          setLiveCooldowns(data.liveCooldowns);
        }
      })
      .catch(() => {});

    fetch('/api/capabilities', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) setCapabilities(data);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [isOpen, onProviderKeysUpdated]);

  const envProviders = useMemo(() => {
    const capMap = getCapabilitiesEnvMap();
    const userFields = getUserConfigFields();
    const labelByCapId = new Map<string, string>(
      userFields.map((f) => [f.id, f.label])
    );
    return Object.entries(capMap).map(([id, varName]) => ({
      id,
      label: labelByCapId.get(id) ?? id,
      varName,
    }));
  }, []);

  const handleClose = () => {
    setTabOverride(null);
    dialogRef.current?.close();
    if (isOpen) onClose();
  };

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';

  const copyText = (key: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleClearHistory = () => {
    clearAllLocalHistory();
    onDataCleared();
    setClearedMsg('Browser search history cleared.');
    setTimeout(() => setClearedMsg(null), 2500);
  };

  const handlePurgeAll = async () => {
    const response = await fetch('/api/providers', { method: 'DELETE' });
    if (!response.ok) {
      setClearedMsg('Unable to remove saved keys; try again.');
      return;
    }
    const data = await response.json().catch(() => null);
    onProviderKeysUpdated(
      {},
      typeof data?.usedBytes === 'number' && typeof data?.maxBytes === 'number'
        ? { usedBytes: data.usedBytes, maxBytes: data.maxBytes }
        : { usedBytes: 2, maxBytes: 2500 }
    );
    clearAllLocalData();
    onDataCleared();
    setClearedMsg('All browser data purged completely.');
    setTimeout(() => setClearedMsg(null), 2500);
  };

  const handleSaveProfile = async () => {
    setProfileBusy(true);
    setProfileMsg(null);
    try {
      const res = await fetch('/api/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile: draftProfile }),
      });
      const data = await res.json();
      if (!res.ok) {
        const detail = Array.isArray(data?.details) ? data.details.join(' · ') : '';
        throw new Error(detail || data?.error || 'Unable to save search profile');
      }
      setDraftProfile(data.profile);
      setProfileDirty(false);
      onProfileUpdated?.(data.profile);
      setProfileMsg({ kind: 'ok', text: 'Saved to ~/.pharol/config.json' });
    } catch (err) {
      setProfileMsg({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to save profile',
      });
    } finally {
      setProfileBusy(false);
    }
  };

  const handleResetProfile = async () => {
    setProfileBusy(true);
    setProfileMsg(null);
    try {
      const res = await fetch('/api/config', { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Unable to reset profile');
      setDraftProfile(data.profile);
      setProfileDirty(false);
      onProfileUpdated?.(data.profile);
      setProfileMsg({ kind: 'ok', text: 'Reset to default balanced profile' });
    } catch (err) {
      setProfileMsg({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to reset profile',
      });
    } finally {
      setProfileBusy(false);
    }
  };

  const handleTestMcp = async () => {
    setMcpTestState('testing');
    setMcpTestMsg('');
    const t0 = performance.now();
    try {
      const res = await fetch('/api/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const count = Array.isArray(json?.result?.tools) ? json.result.tools.length : 0;
      const ms = Math.round(performance.now() - t0);
      setMcpTestState('ok');
      setMcpTestMsg(`Connected (${count} MCP tools ready in ${ms}ms)`);
    } catch {
      setMcpTestState('error');
      setMcpTestMsg('Unable to reach /api/mcp');
    }
  };

  const tones: Array<{ id: ColorTheme; label: string }> = [
    { id: 'slate', label: 'Neutral Slate' },
    { id: 'blue', label: 'Deep Cobalt' },
    { id: 'green', label: 'Forest Sage' },
  ];

  const localhostSearchUrl = 'http://localhost:3000/?q=%s';
  const currentSearchUrl = `${origin}/?q=%s`;
  const mcpUrl = `${origin}/api/mcp`;
  const mcpConfigSnippet = JSON.stringify(
    {
      mcpServers: {
        pharol: {
          command: 'npx',
          args: ['-y', '@leviant-labs/pharol-cli', 'mcp'],
        },
      },
    },
    null,
    2
  );

  const configuredKeysCount = Object.values(providerKeyStatus).filter((v) => v === true).length;

  const tabs: Array<{ id: ModalTab; label: string }> = [
    { id: 'privacy', label: 'Privacy' },
    { id: 'keys', label: configuredKeysCount > 0 ? `Keys & Quotas (${configuredKeysCount})` : 'Keys & Quotas' },
    { id: 'engines', label: 'Engines & Fallback' },
    { id: 'fusion', label: 'Ranking & Fusion' },
    { id: 'feeds', label: 'Region & Feeds' },
    { id: 'mcp', label: 'MCP' },
  ];

  const tabHeading: Record<ModalTab, string> = {
    privacy: 'Settings & Privacy',
    keys: 'BYO Keys & Live Quotas',
    engines: 'Engines & Keyless-First Pools',
    fusion: 'Ranking & Fusion',
    feeds: 'Region Wires & Custom Feeds',
    mcp: 'MCP Server & Browser Search',
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="privacy-dialog-title"
      className="w-full max-w-3xl open:flex items-center justify-center p-2 sm:p-4"
      {...({ closedby: 'any' } as Record<string, unknown>)}
    >
      <OpticalGlassPane
        variant="reader"
        iridescent
        className="w-full max-w-3xl max-h-[90vh] text-left overflow-hidden"
        contentClassName="flex flex-col min-h-0 max-h-[90vh]"
      >
        {/* Dialog Header */}
        <div className="flex items-center justify-between px-6 pt-5 pb-3 border-b border-neutral-900/10 dark:border-white/[0.08] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {activeTab === 'privacy' ? (
              <Settings className="h-4 w-4 text-neutral-700 dark:text-neutral-300 shrink-0" />
            ) : activeTab === 'keys' ? (
              <KeyRound className="h-4 w-4 text-neutral-700 dark:text-neutral-300 shrink-0" />
            ) : activeTab === 'engines' ? (
              <SlidersHorizontal className="h-4 w-4 text-neutral-700 dark:text-neutral-300 shrink-0" />
            ) : activeTab === 'fusion' ? (
              <Sliders className="h-4 w-4 text-neutral-700 dark:text-neutral-300 shrink-0" />
            ) : activeTab === 'feeds' ? (
              <Rss className="h-4 w-4 text-neutral-700 dark:text-neutral-300 shrink-0" />
            ) : (
              <Terminal className="h-4 w-4 text-neutral-700 dark:text-neutral-300 shrink-0" />
            )}
            <h1
              id="privacy-dialog-title"
              className="text-sm font-semibold text-neutral-950 dark:text-white truncate"
            >
              {tabHeading[activeTab]}
            </h1>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="squircle-xs pharol-glass-chip p-1.5 text-neutral-600 hover:text-neutral-950 dark:text-neutral-200 dark:hover:text-white shrink-0"
            aria-label="Close settings modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Horizontal Tablist */}
        <div
          role="tablist"
          aria-label="Settings sections"
          className="px-6 pt-2.5 pb-1.5 flex items-center gap-1.5 border-b border-neutral-900/10 dark:border-white/[0.08] text-xs overflow-x-auto scrollbar-none shrink-0"
        >
          {tabs.map((t) => {
            const selected = activeTab === t.id;
            return (
              <button
                key={t.id}
                role="tab"
                id={`tab-${t.id}`}
                aria-selected={selected}
                aria-controls={`panel-${t.id}`}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`squircle-xs px-3 py-1.5 font-medium transition-colors whitespace-nowrap shrink-0 ${
                  selected
                    ? 'pharol-liquid-btn'
                    : 'text-neutral-600 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-neutral-100'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Scrollable Tab Content */}
        <div
          role="tabpanel"
          id={`panel-${activeTab}`}
          aria-labelledby={`tab-${activeTab}`}
          className="min-h-0 flex-1 overflow-y-auto optical-scroll px-6 py-4 space-y-4 text-xs text-neutral-600 dark:text-neutral-300"
        >
          {activeTab === 'privacy' ? (
            <>
              <OpticalAperture density="display" className="p-4 space-y-1.5">
                <div className="flex items-center gap-2 font-medium text-neutral-900 dark:text-neutral-100">
                  <Lock className="h-3.5 w-3.5 text-neutral-500 dark:text-neutral-300" />
                  <span>Stateless Zero-Telemetry Search</span>
                </div>
                <p className="leading-relaxed text-neutral-600 dark:text-neutral-300">
                  Search defaults live locally in{' '}
                  <code className="font-mono text-[0.6875rem] bg-neutral-900/10 dark:bg-white/10 px-1.5 py-0.5 squircle-xs">
                    ~/.pharol/config.json
                  </code>
                  . Optional API keys live in an encrypted HttpOnly cookie for eight hours, while history &amp; bookmarks stay strictly in{' '}
                  <code className="font-mono text-[0.6875rem] bg-neutral-900/10 dark:bg-white/10 px-1.5 py-0.5 squircle-xs">
                    localStorage
                  </code>
                  .
                </p>
              </OpticalAperture>

              <div className="space-y-2">
                <div className="font-semibold text-neutral-900 dark:text-neutral-100">
                  Accent Tone
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {tones.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onChangeColorTheme(t.id)}
                      className={`squircle-sm px-2.5 py-2 text-xs font-medium whitespace-nowrap ${
                        colorTheme === t.id
                          ? 'pharol-liquid-btn'
                          : 'pharol-glass-chip text-neutral-700 dark:text-neutral-200'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="font-semibold text-neutral-900 dark:text-neutral-100">
                  Browser Storage Records
                </div>
                <div className="grid grid-cols-2 gap-2 text-center">
                  <div className="squircle-md pharol-glass-inset p-3">
                    <div className="text-lg font-bold text-neutral-950 dark:text-white tabular-nums font-mono">
                      {historyCount}
                    </div>
                    <div className="text-[0.6875rem] text-neutral-500 dark:text-neutral-400">
                      History Items
                    </div>
                  </div>
                  <div className="squircle-md pharol-glass-inset p-3">
                    <div className="text-lg font-bold text-neutral-950 dark:text-white tabular-nums font-mono">
                      {bookmarksCount}
                    </div>
                    <div className="text-[0.6875rem] text-neutral-500 dark:text-neutral-400">
                      Saved Bookmarks
                    </div>
                  </div>
                </div>
              </div>

              {clearedMsg && (
                <div
                  role="status"
                  className="flex items-center gap-1.5 squircle-md pharol-glass-inset p-2.5 text-xs font-medium text-neutral-900 dark:text-neutral-100"
                >
                  <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  <span>{clearedMsg}</span>
                </div>
              )}

              <div className="pt-1 space-y-2">
                <button
                  type="button"
                  onClick={handleClearHistory}
                  disabled={historyCount === 0}
                  className="w-full flex items-center justify-center gap-1.5 squircle-sm pharol-glass-chip py-2 text-xs font-medium text-neutral-700 disabled:opacity-40 dark:text-neutral-200"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear Search History Only</span>
                </button>

                <button
                  type="button"
                  onClick={handlePurgeAll}
                  className="w-full flex items-center justify-center gap-1.5 squircle-sm pharol-liquid-btn py-2 text-xs font-medium"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Purge All Local Data</span>
                </button>
              </div>
            </>
          ) : activeTab === 'keys' ? (
            <KeysQuotasTab
              configured={providerKeyStatus}
              cookieBytes={providerCookieBytes}
              liveCooldowns={liveCooldowns}
              envKeysActive={capabilities?.envKeysActive}
              vaultActive={vaultActive}
              keySources={keySources}
              onKeysUpdated={onProviderKeysUpdated}
            />
          ) : activeTab === 'engines' ? (
            <EnginesFallbackTab
              profile={draftProfile}
              onChangeProfile={(next) => {
                setDraftProfile(next);
                setProfileDirty(true);
                setProfileMsg(null);
              }}
            />
          ) : activeTab === 'fusion' ? (
            <RankingFusionTab
              profile={draftProfile}
              onChangeProfile={(next) => {
                setDraftProfile(next);
                setProfileDirty(true);
                setProfileMsg(null);
              }}
            />
          ) : activeTab === 'feeds' ? (
            <RegionFeedsTab
              profile={draftProfile}
              onChangeProfile={(next) => {
                setDraftProfile(next);
                setProfileDirty(true);
                setProfileMsg(null);
              }}
            />
          ) : (
            <>
              {/* Desktop Browser Default Search Engine URL */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 font-semibold text-neutral-900 dark:text-neutral-100">
                  <Globe className="h-3.5 w-3.5 text-neutral-500" />
                  <span>Desktop Browser Search Engine URL</span>
                </div>
                <p className="text-[0.75rem] leading-relaxed text-neutral-500 dark:text-neutral-400">
                  Add this URL under Chrome / Brave / Firefox <strong>Search Engines → Site Search</strong>. OpenSearch autodiscovery is active at{' '}
                  <a
                    href="/opensearch.xml"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono underline hover:text-neutral-900 dark:hover:text-neutral-100"
                  >
                    /opensearch.xml
                  </a>
                  .
                </p>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 squircle-md pharol-glass-inset px-3 py-2">
                    <div className="min-w-0">
                      <div className="text-[0.625rem] uppercase tracking-wider text-neutral-400">
                        Localhost URL
                      </div>
                      <code className="block truncate font-mono text-[0.75rem] text-neutral-900 dark:text-neutral-100">
                        {localhostSearchUrl}
                      </code>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyText('localhost-url', localhostSearchUrl)}
                      className="inline-flex items-center gap-1 squircle-xs pharol-glass-chip px-2.5 py-1 text-[0.75rem] font-medium text-neutral-700 dark:text-neutral-200 shrink-0"
                    >
                      {copiedKey === 'localhost-url' ? (
                        <Check className="h-3 w-3 text-emerald-500" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      <span>{copiedKey === 'localhost-url' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>

                  {origin !== 'http://localhost:3000' && (
                    <div className="flex items-center justify-between gap-2 squircle-md pharol-glass-inset px-3 py-2">
                      <div className="min-w-0">
                        <div className="text-[0.625rem] uppercase tracking-wider text-neutral-400">
                          Current Instance URL
                        </div>
                        <code className="block truncate font-mono text-[0.75rem] text-neutral-900 dark:text-neutral-100">
                          {currentSearchUrl}
                        </code>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyText('current-url', currentSearchUrl)}
                        className="inline-flex items-center gap-1 squircle-xs pharol-glass-chip px-2.5 py-1 text-[0.75rem] font-medium text-neutral-700 dark:text-neutral-200 shrink-0"
                      >
                        {copiedKey === 'current-url' ? (
                          <Check className="h-3 w-3 text-emerald-500" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        <span>{copiedKey === 'current-url' ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* MCP Server Mode */}
              <div className="space-y-2.5 pt-2 border-t border-neutral-900/10 dark:border-white/10">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-neutral-900 dark:text-neutral-100">
                    <Terminal className="h-3.5 w-3.5 text-neutral-500" />
                    <span>Hosted MCP Server Endpoint</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleTestMcp}
                    disabled={mcpTestState === 'testing'}
                    className="inline-flex items-center gap-1 squircle-xs pharol-glass-chip px-3 py-1 text-[0.75rem] font-medium text-neutral-700 dark:text-neutral-200"
                  >
                    <Play className="h-3 w-3" />
                    <span>{mcpTestState === 'testing' ? 'Testing...' : 'Test MCP'}</span>
                  </button>
                </div>

                {mcpTestMsg && (
                  <div
                    role="status"
                    className={`squircle-md pharol-glass-inset px-3 py-2 text-[0.75rem] font-mono ${
                      mcpTestState === 'ok'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {mcpTestMsg}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 squircle-md pharol-glass-inset px-3 py-2">
                  <code className="truncate font-mono text-[0.75rem] text-neutral-900 dark:text-neutral-100">
                    {mcpUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyText('mcp-url', mcpUrl)}
                    className="inline-flex items-center gap-1 squircle-xs pharol-glass-chip px-2.5 py-1 text-[0.75rem] font-medium text-neutral-700 dark:text-neutral-200 shrink-0"
                  >
                    {copiedKey === 'mcp-url' ? (
                      <Check className="h-3 w-3 text-emerald-500" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copiedKey === 'mcp-url' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>

                <OpticalAperture density="text" className="relative p-3 text-[0.75rem] font-mono text-neutral-200 overflow-x-auto">
                  <button
                    type="button"
                    onClick={() => copyText('mcp-json', mcpConfigSnippet)}
                    className="absolute right-2 top-2 inline-flex items-center gap-1 squircle-xs bg-white/15 px-2.5 py-0.5 text-[0.6875rem] text-neutral-100 hover:bg-white/25"
                  >
                    {copiedKey === 'mcp-json' ? 'Copied' : 'Copy JSON'}
                  </button>
                  <pre className="leading-relaxed">{mcpConfigSnippet}</pre>
                </OpticalAperture>

                <div className="grid grid-cols-2 gap-1.5 pt-1">
                  {SEARX_MCP_TOOLS.map((t) => (
                    <div key={t.name} className="squircle-sm pharol-glass-inset px-2.5 py-1.5">
                      <div className="font-mono text-[0.75rem] font-semibold text-neutral-900 dark:text-neutral-100">
                        {t.name}
                      </div>
                      <div className="text-[0.6875rem] text-neutral-500 dark:text-neutral-400 truncate">
                        {t.title}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Server Environment Summary */}
              <div className="space-y-2 pt-2 border-t border-neutral-900/10 dark:border-white/10">
                <div className="font-semibold text-neutral-900 dark:text-neutral-100">
                  Upstream Rate-Limit Mode (Server Env)
                </div>
                <p className="text-[0.75rem] leading-relaxed text-neutral-500 dark:text-neutral-400">
                  All providers run keyless by default (except CORE v3). Add your own keys in{' '}
                  <button
                    type="button"
                    onClick={() => setActiveTab('keys')}
                    className="underline font-medium text-neutral-800 dark:text-neutral-200"
                  >
                    Keys &amp; Quotas
                  </button>
                  .
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {envProviders.map((p) => {
                    const active = Boolean(capabilities?.envKeysActive?.[p.id]);
                    return (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-2 squircle-sm pharol-glass-inset px-2.5 py-1.5 text-[0.75rem]"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-neutral-800 dark:text-neutral-200">
                            {p.label}
                          </div>
                          <code className="block truncate font-mono text-[0.6875rem] text-neutral-400">
                            {p.varName}
                          </code>
                        </div>
                        <span
                          className={`font-mono text-[0.6875rem] shrink-0 ${
                            active ? 'text-emerald-700 dark:text-emerald-400' : 'text-neutral-400'
                          }`}
                        >
                          {active ? 'Key Active' : 'Keyless'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-3 border-t border-neutral-900/10 dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="text-xs min-w-0">
            {profileMsg ? (
              <span
                role={profileMsg.kind === 'error' ? 'alert' : 'status'}
                className={
                  profileMsg.kind === 'error'
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }
              >
                {profileMsg.text}
              </span>
            ) : PROFILE_TABS.has(activeTab) && profileDirty ? (
              <span className="text-amber-600 dark:text-amber-400">Unsaved profile changes</span>
            ) : null}
          </div>

          <div className="flex items-center gap-2 ml-auto">
            {PROFILE_TABS.has(activeTab) && (
              <>
                <button
                  type="button"
                  disabled={profileBusy}
                  onClick={handleResetProfile}
                  className="inline-flex items-center gap-1.5 squircle-sm pharol-glass-chip px-3 py-1.5 text-xs font-medium text-neutral-700 dark:text-neutral-200 disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset to Defaults</span>
                </button>
                <button
                  type="button"
                  disabled={profileBusy}
                  onClick={handleSaveProfile}
                  className="squircle-sm pharol-liquid-btn px-4 py-1.5 text-xs font-medium disabled:opacity-50"
                >
                  {profileBusy ? 'Saving…' : 'Save Changes'}
                </button>
              </>
            )}

            <button
              type="button"
              onClick={handleClose}
              className="squircle-sm pharol-glass-chip px-4 py-1.5 text-xs font-medium text-neutral-700 hover:text-neutral-950 dark:text-neutral-200 dark:hover:text-white"
            >
              Close
            </button>
          </div>
        </div>
      </OpticalGlassPane>
    </dialog>
  );
}
