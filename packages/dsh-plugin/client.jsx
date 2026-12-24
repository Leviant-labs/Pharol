/**
 * Pharol settings page for the DSH Web and Desktop clients.
 * Bundled locally; the browser only imports the baseline React modules.
 */
import React, { useCallback, useEffect, useSyncExternalStore, useState } from 'react';
import catalog from './provider-catalog.json';
import { applyProfileAction } from './menu.js';

const NS = 'settings.pharol';
const KEYED = catalog.envFields.filter((field) => field.envKey);
const AI_PROVIDERS = catalog.providers.filter((provider) => provider.kind === 'ai');
const BY_FIELD = Object.fromEntries(catalog.envFields.map((field) => [field.userConfigField, field]));

const en = {
  nav: 'Pharol',
  title: 'Pharol search',
  intro: 'Configure the providers and retrieval policy used by Pharol for every session. Changes apply to the next tool call.',
  keysTitle: 'Provider keys',
  keysHint: 'Reuses keys saved in DSH Models and environment variables. Keys are never shown again or sent to the model. An environment key can be overridden here, but only a key stored in DSH can be removed here.',
  keysChecking: 'Checking key status…',
  keysReady: 'X of Y providers have a key.',
  keysUnavailable: 'Key status is unavailable in this DSH profile.',
  keysSaved: 'Key saved in DSH. New searches use it immediately.',
  keysRemoved: 'Saved key removed. Environment keys can still be used.',
  storeKey: 'Set key',
  replaceKey: 'Replace',
  removeKey: 'Remove',
  cancel: 'Cancel',
  save: 'Save key',
  stored: 'Saved in DSH',
  environment: 'Environment',
  configured: 'Configured',
  notSet: 'Not set',
  keyless: 'Keyless available',
  keyPlaceholder: 'Paste the provider API key',
  policyTitle: 'Search policy',
  policyHint: 'Choose a category, then enable its direct engines and AI fallback providers. Provider keys above unlock keyed access.',
  saved: 'Saved.',
  readOnly: 'This DSH profile does not allow settings changes.',
  engineTitle: 'Direct engines',
  engineHint: 'Enabled engines run for this category before any AI fallback.',
  aiTitle: 'AI search pool',
  aiHint: 'Enabled AI providers are tried in chain order. Select which tier each provider belongs to.',
  tier1: 'Tier 1',
  tier2: 'Tier 2',
  slots: 'AI slots',
  disabled: 'Disabled',
  strategy: 'Key strategy',
  selection: 'Pool selection',
  expand: 'Expand the pool when core engines fail',
  noPool: 'This category uses its direct engines only and has no AI pool.',
  fusionTitle: 'Result fusion',
  fusion: 'Fusion method',
  readerTitle: 'Page reader',
  readerHint: 'The reader follows this fallback order when extracting a page.',
  readerStrategy: 'Reader key strategy',
  readerChain: 'Standard reader chain',
  categoryAll: 'All',
  categoryCode: 'Code',
  categoryScience: 'Science',
  categoryNews: 'News',
  categoryImages: 'Images',
  categoryVideos: 'Videos',
  resetCategory: 'Restore current category',
  resetReader: 'Restore reader defaults',
  resetConfirmCategory: 'Confirm category restore',
  resetConfirmReader: 'Confirm reader restore',
  resetConfirmAll: 'Confirm full restore',
  resetAll: 'Restore all defaults',
  keyStrategy: { 'keyless-first': 'Keyless first', 'keyed-first': 'Keyed first', 'keyless-only': 'Keyless only', 'keyed-only': 'Keyed only' },
  selectionMode: { priority: 'Priority', 'weighted-rotation': 'Weighted rotation', 'round-robin': 'Round robin' },
  fusionMethod: { rrf: 'Reciprocal rank fusion', consensus: 'Consensus', weighted: 'Weighted', recency: 'Recency' },
};

const CSS = `
.pharol-page { display:flex; flex-direction:column; gap:24px; padding:8px 0; color:var(--dsw-alias-label-primary); font:inherit; min-width:0; }
.pharol-head { display:flex; flex-direction:column; gap:6px; }
.pharol-head h2 { margin:0; font-size:18px; line-height:28px; font-weight:500; }
.pharol-copy { margin:0; color:var(--dsw-alias-label-secondary); font-size:13px; line-height:1.6; }
.pharol-section { display:flex; flex-direction:column; gap:9px; min-width:0; }
.pharol-section h3 { margin:0; font-size:13px; line-height:22px; font-weight:500; }
.pharol-card { min-width:0; border:0.5px solid var(--dsw-alias-border-l2); border-radius:14px; background:var(--dsw-alias-bg-layer-1); overflow:hidden; }
.pharol-row { display:flex; align-items:center; flex-wrap:wrap; gap:8px 12px; padding:11px 14px; border-bottom:0.5px solid var(--dsw-alias-border-l2); min-width:0; }
.pharol-row:last-child { border-bottom:none; }
.pharol-row label, .pharol-inline-label { font-size:13px; line-height:1.45; }
.pharol-grow { flex:1; min-width:140px; }
.pharol-name { display:block; font-size:13px; line-height:1.45; font-weight:500; }
.pharol-env { display:block; font:12px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color:var(--dsw-alias-label-secondary); overflow-wrap:anywhere; }
.pharol-badge { font-size:12px; line-height:18px; border:0.5px solid var(--dsw-alias-border-l2); border-radius:6px; padding:1px 7px; color:var(--dsw-alias-label-secondary); white-space:nowrap; }
.pharol-badge.ok { color:var(--dsw-alias-state-success-primary); }
.pharol-btn, .pharol-select, .pharol-input { font:inherit; color:var(--dsw-alias-label-primary); border:0.5px solid var(--dsw-alias-border-l2); background:var(--dsw-alias-bg-layer-1); border-radius:8px; }
.pharol-btn { font-size:12px; line-height:1.5; min-height:30px; padding:4px 10px; cursor:pointer; white-space:nowrap; }
.pharol-btn:hover:not(:disabled) { background:var(--dsw-alias-bg-layer-2); }
.pharol-btn:disabled, .pharol-select:disabled, .pharol-input:disabled { opacity:.55; cursor:default; }
.pharol-btn.strong { font-weight:600; border-color:var(--dsw-alias-brand-primary); }
.pharol-btn.danger { color:var(--dsw-alias-state-error-primary); }
.pharol-input, .pharol-select { font-size:13px; line-height:1.5; min-height:32px; padding:4px 9px; box-sizing:border-box; max-width:100%; }
.pharol-input { flex:1; min-width:150px; }
.pharol-btn:focus-visible, .pharol-input:focus-visible, .pharol-select:focus-visible, .pharol-chip:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:1px; }
.pharol-keyform { display:flex; flex-wrap:wrap; gap:8px; width:100%; align-items:center; }
.pharol-actions { display:flex; flex-wrap:wrap; gap:6px; align-items:center; }
.pharol-notice { margin:0; padding:8px 12px; border-radius:10px; border:0.5px solid var(--dsw-alias-border-l2); font-size:13px; line-height:1.5; }
.pharol-notice.error { color:var(--dsw-alias-state-error-primary); border-color:var(--dsw-alias-state-error-primary); }
.pharol-notice.ok { color:var(--dsw-alias-state-success-primary); }
.pharol-tabs { display:flex; flex-wrap:wrap; gap:6px; }
.pharol-chip { display:inline-flex; align-items:center; gap:5px; cursor:pointer; border:0.5px solid var(--dsw-alias-border-l2); color:var(--dsw-alias-label-primary); background:transparent; font:inherit; font-size:12px; line-height:1.5; padding:4px 10px; border-radius:8px; }
.pharol-chip:hover:not(:disabled) { background:var(--dsw-alias-bg-layer-2); }
.pharol-chip[aria-pressed="true"], .pharol-chip[aria-selected="true"] { border-color:var(--dsw-alias-brand-primary); background:var(--dsw-alias-bg-layer-2); font-weight:500; }
.pharol-chip:disabled { opacity:.55; cursor:default; }
.pharol-chip .tick { color:var(--dsw-alias-brand-primary); }
.pharol-chips { display:flex; flex-wrap:wrap; gap:6px; padding:12px 14px; }
.pharol-gridhead, .pharol-gridrow { display:grid; grid-template-columns:minmax(100px,1fr) 64px 64px; gap:6px; padding:8px 14px; align-items:center; }
.pharol-gridhead { font-size:12px; color:var(--dsw-alias-label-secondary); border-bottom:0.5px solid var(--dsw-alias-border-l2); }
.pharol-gridhead span:nth-child(n+2), .pharol-gridrow input { justify-self:center; }
.pharol-gridrow { font-size:13px; border-bottom:0.5px solid var(--dsw-alias-border-l2); }
.pharol-gridrow:last-child { border-bottom:none; }
.pharol-gridrow label { display:flex; align-items:center; gap:8px; min-width:0; overflow-wrap:anywhere; }
.pharol-gridrow input { width:16px; height:16px; margin:0; accent-color:var(--dsw-alias-brand-primary); }
.pharol-foot { display:flex; flex-wrap:wrap; gap:8px; padding-top:2px; }
.pharol-note { font-size:12px; line-height:1.5; color:var(--dsw-alias-label-secondary); margin:0 0 8px; padding:0 14px; }
`;

const categoryLabel = (key) => `category${key.charAt(0).toUpperCase()}${key.slice(1)}`;
const providerById = (id) => catalog.providers.find((provider) => provider.id === id);
const readableError = (error) => {
  if (error && typeof error.message === 'string' && error.message.trim()) return error.message;
  if (typeof error === 'string') return error;
  return 'The request was not accepted';
};
const keyDocsUrl = 'https://github.com/Leviant-labs/Pharol#optional-provider-keys';

function toggleInList(list, id, enabled) {
  if (enabled) return list.includes(id) ? list : [...list, id];
  return list.filter((item) => item !== id);
}

/**
 * Build a settings page face bound to this plugin's DSH services. The form
 * snapshot owns profile revisions, inheritance, and write recovery; this
 * controller only validates the user's next profile and queues one write.
 */
export function createPharolSettings(ctx) {
  // DSH namespaces a bundle row's form after its profile entry id.
  const form = ctx.configForms.get('include:pharol');
  const credentials = ctx.remote.credentials;
  const subscribeForm = (listener) => form.subscribe(listener);
  const readForm = () => form.getSnapshot();

  return function PharolSettings() {
    const transparent = useSyncExternalStore(subscribeForm, readForm, readForm);
    const [category, setCategory] = useState('all');
    const [statuses, setStatuses] = useState({});
    const [keyStatusNote, setKeyStatusNote] = useState('');
    const [notice, setNotice] = useState(null);
    const [busy, setBusy] = useState(false);
    const [editing, setEditingKey] = useState('');
    const [draft, setDraft] = useState('');
    const [armed, setArmed] = useState('');

    const refreshKeys = useCallback(async () => {
      // Do not leave a typed key in memory across a reload or unmount.
      setDraft('');
      setEditingKey('');
      try {
        const result = await credentials.describe(KEYED.map((field) => field.envKey));
        if (!result.ok) throw new Error(readableError(result.error));
        setStatuses(result.value ?? {});
        setKeyStatusNote('');
      } catch (error) {
        setKeyStatusNote(readableError(error));
      }
    }, []);

    useEffect(() => {
      void refreshKeys();
      const disposers = [
        ctx.remote.$on('credentials/reference-updated', () => { void refreshKeys(); }),
        ctx.on('connection/reset', () => { void refreshKeys(); }),
      ];
      return () => { for (const dispose of disposers) dispose(); };
    }, [refreshKeys]);

    const profile = transparent?.value?.profile;
    if (!profile || transparent.status === 'loading' || transparent.status === 'unavailable') {
      return <div className="pharol-page"><style>{CSS}</style><h2>Pharol search</h2><p className="pharol-copy">{transparent.status === 'unavailable' ? 'The Pharol settings namespace is unavailable in this DSH profile.' : en.keysChecking}</p></div>;
    }
    const writable = transparent.writable !== false && transparent.status !== 'error';

    /** Run one settings mutation; one write at a time keeps form revisions ordered. */
    const commit = async (action) => {
      setBusy(true);
      setNotice(null);
      try {
        const next = applyProfileAction(profile, action, catalog);
        const ok = await form.set('profile', next);
        if (!ok) {
          const after = form.getSnapshot();
          throw new Error(after?.error?.message || 'DSH did not accept the settings change');
        }
        setNotice({ kind: 'ok', text: en.saved });
        setArmed('');
      } catch (error) {
        setNotice({ kind: 'error', text: readableError(error) });
      } finally {
        setBusy(false);
      }
    };

    const setField = (path, value) => commit({ action: 'setField', path, value });
    const setEnabled = (provider, enabled) => commit({ action: 'setProviderEnabled', category, provider, enabled });
    const setChain = (field, value) => commit({ action: 'setChain', category, field, value });
    const pool = profile.categories[category]?.aiPool;
    const activeEngines = profile.categories[category]?.activeEngines ?? [];
    const engines = catalog.providers.filter((provider) => provider.kind !== 'ai' && provider.kind !== 'reader' && provider.categories.includes(category));
    const aiProviders = AI_PROVIDERS.filter((provider) => provider.categories.includes(category));
    const readerProviders = catalog.providers.filter((provider) => provider.categories.includes('reader'));
    const configuredCount = KEYED.filter((field) => statuses[field.envKey]?.configured).length;
    const disabled = busy || !writable;
    const reset = (kind) => {
      if (armed !== kind) { setArmed(kind); return; }
      void commit(kind === 'all' ? { action: 'resetProfile' } : kind === 'reader' ? { action: 'resetReader' } : { action: 'resetCategory', category });
    };

    const saveKey = async (event, field) => {
      event.preventDefault();
      if (!draft.trim()) return;
      setBusy(true);
      setNotice(null);
      try {
        const result = await credentials.set(field.envKey, draft.trim());
        if (!result.ok) throw new Error(readableError(result.error));
        setDraft('');
        setEditingKey('');
        await refreshKeys();
        setNotice({ kind: 'ok', text: en.keysSaved });
      } catch (error) {
        setNotice({ kind: 'error', text: readableError(error) });
      } finally {
        setBusy(false);
      }
    };

    const removeKey = async (envKey) => {
      setBusy(true);
      setNotice(null);
      try {
        const result = await credentials.unset(envKey);
        if (!result.ok) throw new Error(readableError(result.error));
        await refreshKeys();
        setNotice({ kind: 'ok', text: en.keysRemoved });
      } catch (error) {
        setNotice({ kind: 'error', text: readableError(error) });
      } finally {
        setBusy(false);
      }
    };

    return (
      <div className="pharol-page">
        <style>{CSS}</style>
        <header className="pharol-head">
          <h2>{en.title}</h2>
          <p className="pharol-copy">{en.intro}</p>
        </header>
        {!writable && <p className="pharol-notice error" role="status">{en.readOnly}</p>}
        {notice && <p className={`pharol-notice ${notice.kind}`} role="status">{notice.text}</p>}

        <section className="pharol-section" aria-labelledby="pharol-keys-title">
          <h3 id="pharol-keys-title">{en.keysTitle}</h3>
          <p className="pharol-copy">{en.keysHint}{' '}<a href={keyDocsUrl} target="_blank" rel="noreferrer" style={{ color: 'var(--dsw-alias-brand-primary)' }}>Provider key guide</a></p>
          <p className="pharol-copy" role="status">{keyStatusNote ? `${en.keysUnavailable} ${keyStatusNote}` : `${en.keysReady.replace('X', String(configuredCount)).replace('Y', String(KEYED.length))}`}{keyStatusNote ? '' : ''}</p>
          <div className="pharol-card">
            {KEYED.map((field) => {
              const provider = BY_FIELD[field.userConfigField];
              const info = statuses[field.envKey];
              const state = !info ? en.keysChecking : !info.configured ? (provider.supportsKeyless ? en.keyless : en.notSet) : info.source === 'file' ? en.stored : info.source === 'env' ? en.environment : en.configured;
              return (
                <div className="pharol-row" key={field.envKey}>
                  <div className="pharol-grow">
                    <span className="pharol-name">{field.label}</span>
                    <code className="pharol-env">{field.envKey}</code>
                  </div>
                  <span className={`pharol-badge ${info?.configured ? 'ok' : ''}`}>{state}</span>
                  {editing === field.envKey ? (
                    <form className="pharol-keyform" onSubmit={(event) => void saveKey(event, field)}>
                      <input className="pharol-input" style={{ flexBasis: '210px' }} type="password" autoComplete="off" autoFocus spellCheck={false} aria-label={`${provider.label} API key`} placeholder={en.keyPlaceholder} value={draft} onChange={(event) => setDraft(event.target.value)} disabled={disabled} />
                      <div className="pharol-actions">
                        <button className="pharol-btn strong" type="submit" disabled={disabled || !draft.trim()}>{en.save}</button>
                        <button className="pharol-btn" type="button" disabled={busy} onClick={() => { setEditingKey(''); setDraft(''); }}>{en.cancel}</button>
                      </div>
                    </form>
                  ) : (
                    <div className="pharol-actions">
                      <button className="pharol-btn" type="button" disabled={disabled || busy} onClick={() => { setEditingKey(field.envKey); setDraft(''); }}>{info?.configured ? en.replaceKey : en.storeKey}</button>
                      {info?.configured && info.source === 'file' && info.writable !== false && <button className="pharol-btn danger" type="button" disabled={disabled} onClick={() => void removeKey(field.envKey)}>{en.removeKey}</button>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        <section className="pharol-section" aria-labelledby="pharol-policy-title">
          <h3 id="pharol-policy-title">{en.policyTitle}</h3>
          <p className="pharol-copy">{en.policyHint}</p>
          <div className="pharol-tabs" role="tablist" aria-label={en.policyTitle}>
            {catalog.options.categories.map((key) => (
              <button key={key} type="button" role="tab" className="pharol-chip" aria-selected={category === key} onClick={() => { setCategory(key); setArmed(''); }}>{en[categoryLabel(key)]}</button>
            ))}
          </div>

          <h3>{en.engineTitle}</h3>
          <p className="pharol-copy">{en.engineHint}</p>
          <div className="pharol-card">
            <div className="pharol-chips">
              {engines.map((provider) => {
                const on = activeEngines.includes(provider.id);
                return <button key={provider.id} type="button" className="pharol-chip" aria-pressed={on} disabled={disabled} title={provider.rateMeta?.keyless || provider.rateMeta?.keyed || provider.label} onClick={() => void setEnabled(provider.id, !on)}><span className="tick" aria-hidden="true">{on ? '✓' : '+'}</span>{provider.label}</button>;
              })}
            </div>
          </div>

          <h3>{en.aiTitle}</h3>
          {pool ? (
            <>
              <p className="pharol-copy">{en.aiHint}</p>
              <div className="pharol-card">
                <div className="pharol-row">
                  <label className="pharol-inline-label" htmlFor="pharol-ai-slots">{en.slots}</label>
                  <select id="pharol-ai-slots" className="pharol-select" value={pool.slots ?? 0} disabled={disabled} onChange={(event) => void setField(`categories.${category}.aiPool.slots`, Number(event.target.value))}>
                    {[0, 1, 2, 3, 4, 5].map((count) => <option key={count} value={count}>{count === 0 ? en.disabled : count}</option>)}
                  </select>
                  <label className="pharol-inline-label" htmlFor="pharol-ai-strategy">{en.strategy}</label>
                  <select id="pharol-ai-strategy" className="pharol-select" value={pool.strategy} disabled={disabled} onChange={(event) => void setField(`categories.${category}.aiPool.strategy`, event.target.value)}>
                    {catalog.options.strategies.map((value) => <option key={value} value={value}>{en.keyStrategy[value]}</option>)}
                  </select>
                  <label className="pharol-inline-label" htmlFor="pharol-ai-selection">{en.selection}</label>
                  <select id="pharol-ai-selection" className="pharol-select" value={pool.selectionMode} disabled={disabled} onChange={(event) => void setField(`categories.${category}.aiPool.selectionMode`, event.target.value)}>
                    {catalog.options.selectionModes.map((value) => <option key={value} value={value}>{en.selectionMode[value]}</option>)}
                  </select>
                </div>
                {(pool.expandOnCoreFailure !== undefined || pool.tier1Chain || pool.tier2Chain) && (
                  <div className="pharol-row">
                    {pool.expandOnCoreFailure !== undefined && (
                      <label className="pharol-inline-label" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <input type="checkbox" checked={Boolean(pool.expandOnCoreFailure)} disabled={disabled} style={{ accentColor: 'var(--dsw-alias-brand-primary)' }} onChange={(event) => void setField(`categories.${category}.aiPool.expandOnCoreFailure`, event.target.checked)} />
                        {en.expand}
                      </label>
                    )}
                  </div>
                )}
                {pool.tier1Chain && pool.tier2Chain && (
                  <>
                    <div className="pharol-gridhead" aria-hidden="true"><span>{en.aiTitle}</span><span>{en.tier1}</span><span>{en.tier2}</span></div>
                    {aiProviders.map(({ id, label }) => (
                      <div className="pharol-gridrow" key={id}>
                        <span id={`pharol-ai-${id}`}>{label}</span>
                        <input type="checkbox" aria-labelledby={`pharol-ai-${id}`} aria-label={`${label}, ${en.tier1}`} checked={pool.tier1Chain.includes(id)} disabled={disabled} onChange={(event) => void setChain('tier1Chain', toggleInList(pool.tier1Chain, id, event.target.checked))} />
                        <input type="checkbox" aria-labelledby={`pharol-ai-${id}`} aria-label={`${label}, ${en.tier2}`} checked={pool.tier2Chain.includes(id)} disabled={disabled} onChange={(event) => void setChain('tier2Chain', toggleInList(pool.tier2Chain, id, event.target.checked))} />
                      </div>
                    ))}
                  </>
                )}
              </div>
            </>
          ) : <p className="pharol-copy">{en.noPool}</p>}

          <h3>{en.fusionTitle}</h3>
          <div className="pharol-card">
            <div className="pharol-row">
              <label htmlFor="pharol-fusion" className="pharol-inline-label">{en.fusion}</label>
              <select id="pharol-fusion" className="pharol-select" value={profile.fusion.method} disabled={disabled} onChange={(event) => void setField('fusion.method', event.target.value)}>
                {catalog.options.fusionMethods.map((value) => <option key={value} value={value}>{en.fusionMethod[value]}</option>)}
              </select>
            </div>
          </div>

          <h3>{en.readerTitle}</h3>
          <p className="pharol-copy">{en.readerHint}</p>
          <div className="pharol-card">
            <div className="pharol-row">
              <label htmlFor="pharol-reader-strategy" className="pharol-inline-label">{en.readerStrategy}</label>
              <select id="pharol-reader-strategy" className="pharol-select" value={profile.reader.strategy} disabled={disabled} onChange={(event) => void setField('reader.strategy', event.target.value)}>
                {catalog.options.strategies.map((value) => <option key={value} value={value}>{en.keyStrategy[value]}</option>)}
              </select>
            </div>
            <div className="pharol-row" style={{ alignItems: 'flex-start', flexDirection: 'column' }}>
              <span className="pharol-inline-label">{en.readerChain}</span>
              <div className="pharol-chips" style={{ padding: 0 }}>
                {readerProviders.map((provider) => {
                  const on = profile.reader.standardChain.includes(provider.id);
                  return <button key={provider.id} type="button" className="pharol-chip" aria-pressed={on} disabled={disabled} onClick={() => void setChain('standardChain', toggleInList(profile.reader.standardChain, provider.id, !on))}><span className="tick" aria-hidden="true">{on ? '✓' : '+'}</span>{provider.label}</button>;
                })}
              </div>
            </div>
          </div>

          <div className="pharol-foot">
            <button type="button" className="pharol-btn" disabled={disabled} onClick={() => reset('category')}>{armed === 'category' ? en.resetConfirmCategory : en.resetCategory}</button>
            <button type="button" className="pharol-btn" disabled={disabled} onClick={() => reset('reader')}>{armed === 'reader' ? en.resetConfirmReader : en.resetReader}</button>
            <button type="button" className="pharol-btn danger" disabled={disabled} onClick={() => reset('all')}>{armed === 'all' ? en.resetConfirmAll : en.resetAll}</button>
          </div>
        </section>
      </div>
    );
  };
}

export const inject = ['slots', 'locale', 'remote', 'remote.credentials', 'configForms'];

export function apply(ctx) {
  ctx.effect(() => ctx.locale.register(NS, { en }), 'pharol-dsh: locale');
  const t = ctx.locale.bind(NS);
  const PharolSettings = createPharolSettings(ctx);
  const PharolIcon = () => (
    <svg width="16" height="16" viewBox="0 0 36 36" fill="none" aria-hidden="true">
      <path d="M18 4.5 27.5 25H8.5L18 4.5Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <path d="M18 4.5 24.5 31H11.5L18 4.5Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <path d="M12.25 17.25h11.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="18" cy="11.25" r="1.8" fill="currentColor" />
    </svg>
  );
  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section', id: 'pharol', order: 20, label: () => t('nav'), locale: NS,
  }, PharolSettings));
  ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
    name: 'settings.section.icon', id: 'pharol',
  }, PharolIcon));
}
