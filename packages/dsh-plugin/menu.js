/**
 * Provider policy operations shared by the DSH settings page and agent config
 * tool. The caller persists the returned profile using its own trusted store.
 * This module is Node-only and never touches a key or a user profile file.
 */
const PROVIDER_IDS = (catalog) => new Set(catalog.providers.map((p) => p.id));
const KEY_FIELDS = new Set(['tier1Chain', 'tier2Chain', 'standardChain', 'jsCloudflareChain', 'activeEngines']);

function failure(message) {
  const error = new Error(message);
  error.code = 'PHAROL_SETTINGS';
  return error;
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function assertProfileShape(profile, catalog) {
  if (!profile || typeof profile !== 'object' || profile.version !== 1
      || !profile.categories || typeof profile.categories !== 'object'
      || !profile.fusion || !profile.reader || !profile.news) {
    throw failure('The search profile is missing required sections');
  }
  for (const category of catalog.options.categories) {
    if (!profile.categories[category] || !Array.isArray(profile.categories[category].activeEngines)) {
      throw failure(`Missing category policy: ${category}`);
    }
  }
  return profile;
}

/**
 * Validate and apply one settings action to a detached profile. Errors keep
 * the caller's existing profile intact.
 */
export function applyProfileAction(current, action, catalog) {
  const profile = clone(current);
  const ids = PROVIDER_IDS(catalog);
  if (!action || typeof action.action !== 'string') throw failure('Choose a profile action');
  const category = action.category ?? 'all';
  if (!catalog.options.categories.includes(category)) throw failure(`Unknown search category: ${category}`);
  const categoryProfile = profile.categories[category];
  // Weight and family maps are keyed by provider id, not editable numeric
  // controls. Selecting another fusion method still reranks with these weights.
  if (action.action === 'setField' && typeof action.path === 'string' && action.path.startsWith('fusion.engineWeights')) {
    throw failure(`Unknown or read-only profile field: ${action.path}`);
  }
  const pool = () => {
    if (!categoryProfile.aiPool) throw failure(`Category ${category} has no AI pool`);
    return categoryProfile.aiPool;
  };
  const providerList = (value, label, eligible = () => true) => {
    if (!Array.isArray(value) || value.some((id) => typeof id !== 'string')) {
      throw failure(`${label} must be a list of provider IDs`);
    }
    const out = [];
    for (const raw of value) {
      const id = raw.trim().toLowerCase();
      if (!id) continue;
      const provider = catalog.providers.find((candidate) => candidate.id === id);
      if (!ids.has(id) || !eligible(provider)) {
        throw failure(`Unknown provider in ${label}: ${raw}`);
      }
      if (!out.includes(id)) out.push(id);
    }
    return out;
  };

  const setAtPath = (root, segments, value) => {
    let cursor = root;
    for (let index = 0; index < segments.length - 1; index++) {
      const segment = segments[index];
      const key = Array.isArray(cursor) ? Number(segment) : segment;
      if (cursor[key] === undefined || cursor[key] === null || typeof cursor[key] !== 'object') {
        throw failure(`Unknown profile field: ${action.path}`);
      }
      cursor = cursor[key];
    }
    const last = segments.at(-1);
    const key = Array.isArray(cursor) ? Number(last) : last;
    if (key === undefined || key === null || cursor[key] === undefined) throw failure(`Unknown profile field: ${action.path}`);
    if (typeof cursor[key] === 'number') {
      const value = Number(action.value);
      if (!Number.isFinite(value) || action.value === '' || action.value === null) throw failure(`Must be a number: ${action.path}`);
      if ((action.path === 'fusion.rrfK' && (value < 1 || value > 1000))
          || (action.path.endsWith('slotDeadlineMs') && (value < 500 || value > 30_000))
          || (action.path.endsWith('maxTier1Attempts') && (value < 0 || value > 5 || !Number.isInteger(value)))
          || (action.path.endsWith('maxTier2Attempts') && (value < 0 || value > 5 || !Number.isInteger(value)))
          || (action.path.endsWith('slots') && (value < 0 || value > 5 || !Number.isInteger(value)))
          || (action.path === 'news.maxGoogleNewsDecodes' && (value < 0 || value > 50 || !Number.isInteger(value)))) {
        throw failure(`Out-of-range value for ${action.path}`);
      }
      cursor[key] = value;
    } else if (typeof cursor[key] === 'boolean') {
      if (typeof action.value !== 'boolean') throw failure(`Must be true or false: ${action.path}`);
      cursor[key] = action.value;
    } else if (typeof cursor[key] === 'string') {
      if (action.path === 'fusion.method' && !catalog.options.fusionMethods.includes(action.value)) throw failure('Unknown fusion method');
      if (action.path.endsWith('.strategy') && !catalog.options.strategies.includes(action.value)) throw failure('Unknown execution strategy');
      if (action.path.endsWith('.selectionMode') && !catalog.options.selectionModes.includes(action.value)) throw failure('Unknown selection mode');
      if (action.path.endsWith('.coreFailureSubstitute') || action.path.endsWith('.paginationFallback')) {
        if (!ids.has(action.value) || providerList([action.value], action.path).length === 0) {
          throw failure(`Unknown provider: ${action.value}`);
        }
      }
      if (action.path === 'reader.strategy' && !catalog.options.strategies.includes(action.value)) throw failure('Unknown reader strategy');
      if (action.path === 'news.googleNewsDecode' && !['hybrid', 'lazy-only', 'off'].includes(action.value)) throw failure('Unknown news decode setting');
      if (action.path === 'news.region' && !['auto', 'global', 'pt-PT', 'pt-BR', 'en-US', 'en-GB', 'es-ES', 'fr-FR', 'de-DE'].includes(action.value)) {
        throw failure('Unknown news region');
      }
      cursor[key] = action.value.trim();
    } else throw failure(`Unsupported setting: ${action.path}`);
  };

  switch (action.action) {
    case 'setField': {
      if (typeof action.path !== 'string' || action.path.includes('..')) throw failure('A profile field is required');
      const segments = action.path.split('.');
      if (segments.some((segment) => segment === '__proto__' || segment === 'constructor' || segment === 'prototype')) {
        throw failure('Invalid profile field');
      }
      if (KEY_FIELDS.has(segments.at(-1))) throw failure('Use the list actions for provider chains');
      // Credentials, custom feeds, and arbitrary JSON blobs cannot enter via a
      // scalar settings control. Every mutable leaf must exist in the defaults.
      let cursor = profile;
      for (const [index, segment] of segments.entries()) {
        const key = Array.isArray(cursor) ? Number(segment) : segment;
        if (key === undefined || key === null || !Object.hasOwn(cursor, key)) throw failure(`Unknown or read-only profile field: ${action.path}`);
        if (index === segments.length - 1 && typeof cursor[key] !== 'string' && typeof cursor[key] !== 'number' && typeof cursor[key] !== 'boolean') {
          throw failure(`Unsupported setting: ${action.path}`);
        }
        cursor = cursor[key];
      }
      setAtPath(profile, segments, action.value);
      break;
    }
    case 'setProviderEnabled': {
      const id = String(action.provider ?? '').trim().toLowerCase();
      if (!ids.has(id)) throw failure(`Unknown search provider: ${action.provider}`);
      if (!Array.isArray(categoryProfile.activeEngines)) {
        throw failure(`Category ${category} has no configurable direct engines; use its AI pool settings instead`);
      }
      const provider = catalog.providers.find((candidate) => candidate.id === id);
      if (provider.kind === 'ai' || !provider.categories.includes(category)) {
        throw failure(`Provider ${id} is not a direct engine for ${category}`);
      }
      const enabled = Boolean(action.enabled);
      if (enabled && !categoryProfile.activeEngines.includes(id)) categoryProfile.activeEngines.push(id);
      if (!enabled) categoryProfile.activeEngines = categoryProfile.activeEngines.filter((entry) => entry !== id);
      break;
    }
    case 'setChain': {
      const field = action.field;
      if (!KEY_FIELDS.has(field)) throw failure('Unknown provider chain');
      if (field === 'activeEngines') {
        if (!Array.isArray(categoryProfile.activeEngines)) throw failure(`Category ${category} has no configurable direct engines`);
        categoryProfile.activeEngines = providerList(action.value, field, (provider) => provider.kind !== 'ai' && provider.categories.includes(category));
      } else if (field === 'standardChain' || field === 'jsCloudflareChain') {
        profile.reader[field] = providerList(action.value, field, (provider) => provider.categories.includes('reader'));
      } else {
        const target = pool();
        target[field] = providerList(action.value, field, (provider) => provider.kind === 'ai' && provider.categories.includes(category));
      }
      break;
    }
    case 'resetCategory': {
      profile.categories[category] = clone(catalog.defaultProfile.categories[category]);
      break;
    }
    case 'resetReader': {
      profile.reader = clone(catalog.defaultProfile.reader);
      break;
    }
    case 'resetFusion': {
      profile.fusion = clone(catalog.defaultProfile.fusion);
      break;
    }
    case 'resetProfile': {
      return clone(catalog.defaultProfile);
    }
    default: throw failure(`Unknown profile action: ${action.action}`);
  }
  return assertProfileShape(profile, catalog);
}
