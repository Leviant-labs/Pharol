'use client';

import React, { useMemo, useState } from 'react';
import { Eye, EyeOff, KeyRound, Activity, AlertTriangle } from 'lucide-react';
import {
  getCapabilitiesEnvMap,
  getUserConfigFields,
} from '@/lib/providers/manifest';
import { sanitizeTrustedBaseUrl } from '@/lib/search-engine';
import type { ProviderKeyStatus, UserProviderConfig } from '@/lib/search-types';
import { OpticalAperture } from '../OpticalGlassPane';

export interface LiveCooldownSummary {
  providerId: string;
  tier: 'keyless' | 'keyed';
  retryAt: number;
  remainingUsd?: number;
}

interface KeysQuotasTabProps {
  configured: ProviderKeyStatus;
  cookieBytes: { usedBytes: number; maxBytes: number };
  liveCooldowns: LiveCooldownSummary[];
  envKeysActive?: Record<string, boolean>;
  vaultActive?: boolean;
  keySources?: Record<string, string>;
  onKeysUpdated: (
    next: ProviderKeyStatus,
    meta?: { usedBytes: number; maxBytes: number }
  ) => void;
}

function estimateDraftAdditionBytes(draft: UserProviderConfig): number {
  const nonEmpty: Record<string, string> = {};
  for (const [k, v] of Object.entries(draft)) {
    const trimmed = typeof v === 'string' ? v.trim() : '';
    if (trimmed) nonEmpty[k] = trimmed;
  }
  const keys = Object.keys(nonEmpty);
  if (keys.length === 0) return 0;
  return new TextEncoder().encode(JSON.stringify(nonEmpty)).length;
}

function formatRemaining(retryAt: number): string {
  const secs = Math.max(0, Math.round((retryAt - Date.now()) / 1000));
  if (secs < 60) return `${secs}s`;
  const mins = Math.ceil(secs / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.round(mins / 60);
  return `${hrs}h`;
}

export function KeysQuotasTab({
  configured,
  cookieBytes,
  liveCooldowns,
  envKeysActive = {},
  vaultActive = false,
  keySources = {},
  onKeysUpdated,
}: KeysQuotasTabProps) {
  const [draft, setDraft] = useState<UserProviderConfig>({});
  const [showSecrets, setShowSecrets] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [savedMsg, setSavedMsg] = useState('');

  const allUserFields = useMemo(() => getUserConfigFields(), []);
  const keyFields = useMemo(
    () => allUserFields.filter((f) => f.userConfigField !== 'openDeepWikiUrl'),
    [allUserFields]
  );
  const openDeepWikiSpec = useMemo(
    () => allUserFields.find((f) => f.userConfigField === 'openDeepWikiUrl'),
    [allUserFields]
  );

  const envEntries = useMemo(() => {
    const map = getCapabilitiesEnvMap();
    return Object.entries(map).map(([capKey, envName]) => ({
      id: capKey,
      envName,
    }));
  }, []);

  const draftBytes = useMemo(() => estimateDraftAdditionBytes(draft), [draft]);
  const estimatedTotalBytes = cookieBytes.usedBytes + draftBytes;
  const maxBytes = cookieBytes.maxBytes || 2500;
  const usagePct = Math.min(100, Math.round((estimatedTotalBytes / maxBytes) * 100));
  const isNearCap = estimatedTotalBytes >= maxBytes * 0.85;
  const isOverCap = estimatedTotalBytes > maxBytes;

  const sourceLabelFor = (
    field: string,
    isConfigured: boolean,
    envActive: boolean,
    keyless: boolean | undefined
  ): string => {
    const source = keySources[field];
    if (source === 'vault' && isConfigured) return 'Vault active';
    if (source === 'cookie' && isConfigured) return 'Cookie active';
    if (source === 'env') return 'Env active';
    if (isConfigured) return vaultActive ? 'Vault active' : 'Cookie active';
    if (envActive) return 'Env active';
    return keyless ? 'Keyless ready' : 'Key optional';
  };

  const save = async (patch: Record<string, string | null>, clear = false) => {
    setBusy(true);
    setErrorMsg('');
    setSavedMsg('');
    try {
      const response = await fetch('/api/providers', {
        method: clear ? 'DELETE' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        ...(clear ? {} : { body: JSON.stringify(patch) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Unable to save keys');
      setDraft({});
      onKeysUpdated(
        data.configured,
        typeof data.usedBytes === 'number' && typeof data.maxBytes === 'number'
          ? { usedBytes: data.usedBytes, maxBytes: data.maxBytes }
          : undefined
      );
      setSavedMsg(
        clear
          ? 'Saved keys removed.'
          : Object.values(patch).includes(null)
          ? 'Saved setting removed.'
          : vaultActive
          ? 'Saved to Shared Engine Vault (synced with CLI & MCP). Blank fields keep existing keys.'
          : 'Saved securely for eight hours. Blank fields keep existing keys.'
      );
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Unable to save keys');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!window.isSecureContext) {
      setErrorMsg('Use HTTPS to enter API keys. Localhost is supported for development.');
      return;
    }
    if (isOverCap) {
      setErrorMsg(`Cookie byte budget exceeded (${estimatedTotalBytes} / ${maxBytes} B). Remove unused keys before saving.`);
      return;
    }
    const patch = Object.fromEntries(
      Object.entries(draft).filter(([, value]) => typeof value === 'string' && value.trim())
    );
    if (patch.openDeepWikiUrl && !sanitizeTrustedBaseUrl(patch.openDeepWikiUrl)) {
      setErrorMsg('Use a trusted HTTPS endpoint or local HTTP endpoint.');
      return;
    }
    void save(patch);
  };

  return (
    <div className="space-y-5">
      {/* Live Cookie Byte Budget & Active Cooldown Telemetry */}
      <OpticalAperture density="display" className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-neutral-900 dark:text-neutral-100">
            <KeyRound className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
            <span>Encrypted HttpOnly Key Budget</span>
          </div>
          <span
            className={`font-mono text-xs tabular-nums ${
              isOverCap
                ? 'text-rose-600 dark:text-rose-400 font-semibold'
                : isNearCap
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-neutral-600 dark:text-neutral-300'
            }`}
          >
            {cookieBytes.usedBytes} B saved
            {draftBytes > 0 ? ` + ${draftBytes} B draft` : ''} / {maxBytes.toLocaleString()} B
          </span>
        </div>

        <div className="h-1.5 w-full overflow-hidden rounded-full bg-neutral-900/10 dark:bg-white/[0.08]">
          <div
            className={`h-full transition-all duration-300 ${
              isOverCap
                ? 'bg-rose-500'
                : isNearCap
                ? 'bg-amber-400'
                : 'bg-sky-500/80'
            }`}
            style={{ width: `${usagePct}%` }}
          />
        </div>

        <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
          Keys are encrypted with AES-256-GCM in an HttpOnly cookie (8h TTL) and only used after keyless tiers hit cooldown or under keyed strategies.
        </p>

        {vaultActive && (
          <div className="squircle-sm pharol-glass-inset px-3 py-2.5 space-y-1">
            <p className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
              {'Shared Engine Vault · synced with CLI & MCP'}
            </p>
            <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
              Keys saved here on this machine are shared with the Pharol CLI and MCP server.
              On Windows, NTFS user profile ACLs govern who can access the vault files.
            </p>
          </div>
        )}

        {/* Live Cooldowns */}
        <div className="pt-2 border-t border-neutral-900/10 dark:border-white/[0.07]">
          <div className="flex items-center gap-1.5 text-[0.75rem] font-medium text-neutral-700 dark:text-neutral-200 mb-1.5">
            <Activity className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Live Split Cooldown Ledger</span>
          </div>
          {liveCooldowns.length === 0 ? (
            <p className="font-mono text-[0.75rem] text-neutral-500 dark:text-neutral-400">
              All keyless &amp; keyed buckets clear (0 active cooldowns).
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 font-mono text-[0.75rem]">
              {liveCooldowns.map((cd, i) => (
                <div
                  key={`${cd.providerId}-${cd.tier}-${i}`}
                  className="flex items-center justify-between squircle-xs pharol-glass-inset px-2.5 py-1.5"
                >
                  <span className="truncate text-neutral-800 dark:text-neutral-200">
                    {cd.providerId} <span className="text-neutral-500">({cd.tier})</span>
                  </span>
                  <span className="text-amber-600 dark:text-amber-400 tabular-nums shrink-0 ml-2">
                    {formatRemaining(cd.retryAt)}
                    {cd.remainingUsd !== undefined ? ` · $${cd.remainingUsd.toFixed(3)}` : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </OpticalAperture>

      {/* Dynamic Manifest-Derived User Keys Form */}
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
            Optional Tier-2 &amp; Quota Keys ({keyFields.length} providers)
          </h2>
          <button
            type="button"
            onClick={() => setShowSecrets(!showSecrets)}
            aria-label={showSecrets ? 'Hide entered keys' : 'Show entered keys'}
            className="inline-flex items-center gap-1.5 squircle-xs pharol-glass-chip px-3 py-1 text-xs text-neutral-700 dark:text-neutral-200"
          >
            {showSecrets ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            <span>{showSecrets ? 'Hide' : 'Reveal'}</span>
          </button>
        </div>

        <fieldset disabled={busy} className="space-y-3 disabled:opacity-60">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {keyFields.map((spec) => {
              const field = spec.userConfigField;
              const isConfigured = Boolean(configured[field]);
              const hintId = `hint-${field}`;
              const envActive = Boolean(envKeysActive[spec.id]);
              return (
                <div key={field} className="squircle-md pharol-glass-inset p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor={`key-${field}`}
                      className="font-medium text-xs text-neutral-900 dark:text-neutral-100"
                    >
                      {spec.label}
                    </label>
                    <span className="font-mono text-[0.6875rem] text-neutral-500 dark:text-neutral-400">
                      {sourceLabelFor(field, isConfigured, envActive, Boolean(spec.rateMeta.keyless))}
                    </span>
                  </div>

                  <input
                    id={`key-${field}`}
                    type={showSecrets ? 'text' : 'password'}
                    autoComplete="off"
                    spellCheck={false}
                    autoCapitalize="none"
                    maxLength={512}
                    aria-describedby={hintId}
                    value={draft[field] || ''}
                    onChange={(event) =>
                      setDraft((previous) => ({ ...previous, [field]: event.target.value }))
                    }
                    placeholder={isConfigured ? 'Saved · enter a replacement' : `Enter ${spec.label} key…`}
                    className="w-full squircle-sm pharol-glass-inset px-3 py-2 text-xs font-mono text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-1 focus:ring-sky-400/30"
                  />

                  <p id={hintId} className="text-[0.6875rem] text-neutral-500 dark:text-neutral-400 leading-snug">
                    {spec.rateMeta.keyless || spec.rateMeta.keyed || 'Optional provider credential'}
                    {spec.rateMeta.keyed && spec.rateMeta.keyless ? ` · Keyed: ${spec.rateMeta.keyed}` : ''}
                  </p>

                  <div className="flex items-center gap-3">
                    {field === 'openAlexApiKey' && (
                      <a
                        href="https://openalex.org/settings/api"
                        target="_blank"
                        rel="noreferrer"
                        className="text-[0.6875rem] underline text-neutral-600 dark:text-neutral-300"
                      >
                        Get a free OpenAlex key
                      </a>
                    )}
                    {isConfigured && (
                      <button
                        type="button"
                        onClick={() => void save({ [field]: null })}
                        className="text-[0.6875rem] underline text-neutral-600 hover:text-neutral-900 dark:text-neutral-300 dark:hover:text-white"
                      >
                        Remove saved key
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {openDeepWikiSpec && (
            <div className="squircle-md pharol-glass-inset p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="opendeepwiki-url-input"
                  className="font-medium text-xs text-neutral-900 dark:text-neutral-100"
                >
                  Trusted OpenDeepWiki Endpoint
                </label>
                <span className="font-mono text-[0.6875rem] text-neutral-500 dark:text-neutral-400">
                  {sourceLabelFor(
                    'openDeepWikiUrl',
                    Boolean(configured.openDeepWikiUrl),
                    false,
                    true
                  )}
                </span>
              </div>
              <input
                id="opendeepwiki-url-input"
                type="url"
                maxLength={512}
                aria-describedby="hint-opendeepwiki"
                value={draft.openDeepWikiUrl || ''}
                onChange={(event) =>
                  setDraft((previous) => ({ ...previous, openDeepWikiUrl: event.target.value }))
                }
                placeholder={
                  configured.openDeepWikiUrl
                    ? 'Saved · enter a replacement'
                    : 'https://your-trusted-instance.example'
                }
                className="w-full squircle-sm pharol-glass-inset px-3 py-2 text-xs font-mono text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-1 focus:ring-sky-400/30"
              />
              <p id="hint-opendeepwiki" className="text-[0.6875rem] text-neutral-500 dark:text-neutral-400">
                Only point at a self-hosted or explicitly trusted OpenDeepWiki URL.
              </p>
              {configured.openDeepWikiUrl && (
                <button
                  type="button"
                  onClick={() => void save({ openDeepWikiUrl: null })}
                  className="text-[0.6875rem] underline text-neutral-600 dark:text-neutral-300"
                >
                  Remove endpoint
                </button>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={isOverCap}
              className="flex-1 squircle-sm pharol-liquid-btn py-2 px-4 text-xs font-medium disabled:opacity-50"
            >
              {busy ? 'Saving…' : 'Save keys securely'}
            </button>
            <button
              type="button"
              onClick={() => void save({}, true)}
              className="squircle-sm pharol-glass-chip px-4 py-2 text-xs text-neutral-700 dark:text-neutral-200"
            >
              Remove all keys
            </button>
          </div>
        </fieldset>

        {errorMsg && (
          <p
            role="alert"
            className="flex items-center gap-2 squircle-sm border border-amber-500/40 px-3 py-2.5 text-xs text-amber-700 dark:text-amber-300"
          >
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>{errorMsg}</span>
          </p>
        )}
        {savedMsg && (
          <p role="status" className="squircle-sm pharol-glass-inset px-3 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
            {savedMsg}
          </p>
        )}
      </form>

      {/* Server Environment Summary */}
      <div className="pt-2 border-t border-neutral-900/10 dark:border-white/[0.08] space-y-2">
        <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
          Server Environment Status (.env)
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
          {envEntries.map(({ id, envName }) => {
            const active = Boolean(envKeysActive[id]);
            return (
              <div
                key={id}
                className="flex items-center justify-between gap-2 squircle-xs pharol-glass-inset px-2.5 py-1.5 text-[0.75rem]"
              >
                <span className="font-mono truncate text-neutral-600 dark:text-neutral-300">
                  {envName}
                </span>
                <span
                  className={`font-mono shrink-0 ${
                    active ? 'text-emerald-700 dark:text-emerald-400' : 'text-neutral-400'
                  }`}
                >
                  {active ? 'Active' : 'Keyless'}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
