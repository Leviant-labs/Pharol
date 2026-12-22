import {
  getDefaultEngineWeights,
  getEngineFamilies,
  isKnownProviderId,
} from '../providers/manifest';
import type { SearchCategory, SearchRegion } from '../search-types';
import type { CustomFeedConfig } from './opml';
import { validateFeedUrl } from './url-utils';

export type ExecutionStrategy = 'keyless-first' | 'keyed-first' | 'keyless-only' | 'keyed-only';
export type SelectionMode = 'priority' | 'weighted-rotation' | 'round-robin';
export type FusionMethod = 'rrf' | 'consensus' | 'weighted' | 'recency';
export type GoogleNewsDecodeMode = 'hybrid' | 'lazy-only' | 'off';
export type ProfilePresetName = 'balanced' | 'zero-ai' | 'max-recall';

export interface AiPoolConfig {
  slots: number;
  expandOnCoreFailure: boolean;
  coreFailureSubstitute?: string;
  paginationFallback?: string;
  strategy: ExecutionStrategy;
  selectionMode: SelectionMode;
  tier1Chain: string[];
  tier2Chain: string[];
  slotDeadlineMs: number;
  maxTier1Attempts: number;
  maxTier2Attempts: number;
}

export interface CategoryProfileConfig {
  activeEngines: string[];
  aiPool?: AiPoolConfig;
  intentGating?: boolean;
  signalGating?: boolean;
}

export interface SearchProfile {
  version: 1;
  categories: Record<SearchCategory, CategoryProfileConfig>;
  reader: {
    strategy: ExecutionStrategy;
    standardChain: string[];
    jsCloudflareChain: string[];
    tier2Chain: string[];
  };
  news: {
    region: SearchRegion;
    googleNewsDecode: GoogleNewsDecodeMode;
    maxGoogleNewsDecodes: number;
    substackSearch: boolean;
    runOnEmptyQuery: boolean;
    customFeeds: CustomFeedConfig[];
  };
  fusion: {
    method: FusionMethod;
    rrfK: number;
    engineWeights: Record<string, number>;
    engineFamilies: Record<string, string>;
  };
}

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends Array<infer U>
    ? Array<U>
    : T[K] extends object
    ? DeepPartial<T[K]>
    : T[K];
};

export interface SearchPolicyOverrides {
  fusion?: FusionMethod;
  strategy?: ExecutionStrategy;
  tier1?: string[];
  noAi?: boolean;
  engines?: string[];
  profile?: string;
  profilePatch?: DeepPartial<SearchProfile>;
}

export const EXECUTION_STRATEGIES: readonly ExecutionStrategy[] = [
  'keyless-first',
  'keyed-first',
  'keyless-only',
  'keyed-only',
];

export const SELECTION_MODES: readonly SelectionMode[] = [
  'priority',
  'weighted-rotation',
  'round-robin',
];

export const FUSION_METHODS: readonly FusionMethod[] = [
  'rrf',
  'consensus',
  'weighted',
  'recency',
];

export const VALID_SEARCH_REGIONS: readonly SearchRegion[] = [
  'auto',
  'global',
  'pt-PT',
  'pt-BR',
  'en-US',
  'en-GB',
  'es-ES',
  'fr-FR',
  'de-DE',
];

export const VALID_GNEWS_DECODE_MODES: readonly GoogleNewsDecodeMode[] = [
  'hybrid',
  'lazy-only',
  'off',
];

const DIRECT_WIRE_IDS = new Set([
  'bbc',
  'npr',
  'guardian',
  'arstechnica',
  'rtp',
  'observador',
  'eco',
  'noticiasaominuto',
  'publico',
]);

export function isValidEngineOrWireId(id: string): boolean {
  const lower = id.trim().toLowerCase();
  return isKnownProviderId(lower) || DIRECT_WIRE_IDS.has(lower);
}

export const DEFAULT_SEARCH_PROFILE: SearchProfile = {
  version: 1,
  categories: {
    all: {
      activeEngines: ['wikipedia', 'duckduckgo', 'marginalia', 'google-news', 'bing-news'],
      intentGating: true,
      aiPool: {
        slots: 1,
        expandOnCoreFailure: true,
        coreFailureSubstitute: 'you',
        strategy: 'keyless-first',
        selectionMode: 'priority',
        tier1Chain: ['keenable', 'tavily', 'you'],
        tier2Chain: [
          'keenable',
          'jina-search',
          'tavily',
          'firecrawl',
          'exa',
          'you',
          'parallel',
          'tinyfish',
        ],
        slotDeadlineMs: 4500,
        maxTier1Attempts: 2,
        maxTier2Attempts: 1,
      },
    },
    code: {
      activeEngines: [
        'github',
        'stackoverflow',
        'grep-app',
        'context7',
        'npm',
        'crates',
        'pypi',
        'mdn',
        'deepwiki',
        'hackernews',
      ],
      signalGating: true,
      aiPool: {
        slots: 1,
        expandOnCoreFailure: false,
        strategy: 'keyless-first',
        selectionMode: 'priority',
        tier1Chain: ['parallel', 'exa', 'keenable'],
        tier2Chain: ['parallel', 'exa', 'keenable'],
        slotDeadlineMs: 4500,
        maxTier1Attempts: 2,
        maxTier2Attempts: 1,
      },
    },
    science: {
      activeEngines: [
        'openalex',
        'europepmc',
        'crossref',
        'arxiv',
        'semanticscholar',
        'inspire',
        'hal',
      ],
      signalGating: true,
      aiPool: {
        slots: 1,
        expandOnCoreFailure: false,
        strategy: 'keyless-first',
        selectionMode: 'priority',
        tier1Chain: ['exa', 'keenable', 'parallel'],
        tier2Chain: ['exa', 'keenable', 'parallel', 'jina-search'],
        slotDeadlineMs: 4500,
        maxTier1Attempts: 2,
        maxTier2Attempts: 1,
      },
    },
    news: {
      activeEngines: ['google-news', 'bing-news', 'duckduckgo-news', 'substack'],
      aiPool: {
        slots: 1,
        expandOnCoreFailure: false,
        strategy: 'keyless-first',
        selectionMode: 'priority',
        tier1Chain: ['tinyfish', 'exa', 'keenable'],
        tier2Chain: ['tinyfish', 'exa', 'keenable'],
        slotDeadlineMs: 4500,
        maxTier1Attempts: 2,
        maxTier2Attempts: 1,
      },
    },
    images: {
      activeEngines: ['openverse', 'wikimedia'],
      aiPool: {
        slots: 1,
        expandOnCoreFailure: false,
        strategy: 'keyless-first',
        selectionMode: 'priority',
        tier1Chain: ['firecrawl', 'parallel'],
        tier2Chain: ['firecrawl', 'parallel', 'jina-search'],
        slotDeadlineMs: 4500,
        maxTier1Attempts: 2,
        maxTier2Attempts: 1,
      },
    },
    videos: {
      activeEngines: ['youtube', 'internet-archive'],
    },
  },
  reader: {
    strategy: 'keyless-first',
    standardChain: ['jina-reader', 'keenable', 'firecrawl', 'tavily', 'parallel', 'exa', 'you'],
    jsCloudflareChain: ['jina-reader', 'firecrawl', 'tavily', 'parallel', 'exa', 'you'],
    tier2Chain: ['jina-reader', 'firecrawl', 'keenable', 'tavily', 'exa', 'you', 'parallel'],
  },
  news: {
    region: 'auto',
    googleNewsDecode: 'lazy-only',
    maxGoogleNewsDecodes: 6,
    substackSearch: true,
    runOnEmptyQuery: false,
    customFeeds: [],
  },
  fusion: {
    method: 'rrf',
    rrfK: 60,
    engineWeights: getDefaultEngineWeights(),
    engineFamilies: getEngineFamilies(),
  },
};

export function cloneSearchProfile(profile: SearchProfile = DEFAULT_SEARCH_PROFILE): SearchProfile {
  return JSON.parse(JSON.stringify(profile)) as SearchProfile;
}

export function buildPresetProfile(preset: ProfilePresetName): SearchProfile {
  const profile = cloneSearchProfile(DEFAULT_SEARCH_PROFILE);
  if (preset === 'balanced') {
    return profile;
  }

  if (preset === 'zero-ai') {
    for (const cat of ['all', 'code', 'science', 'news', 'images', 'videos'] as SearchCategory[]) {
      const pool = profile.categories[cat].aiPool;
      if (pool) pool.slots = 0;
    }
    return profile;
  }

  // max-recall
  if (profile.categories.all.aiPool) {
    profile.categories.all.aiPool.slots = 2;
    profile.categories.all.aiPool.tier1Chain = ['keenable', 'tavily', 'parallel', 'you', 'exa'];
  }
  profile.categories.code.signalGating = false;
  profile.categories.science.signalGating = false;
  profile.news.maxGoogleNewsDecodes = 12;
  return profile;
}

export const PROFILE_PRESETS: Record<ProfilePresetName, SearchProfile> = {
  balanced: buildPresetProfile('balanced'),
  'zero-ai': buildPresetProfile('zero-ai'),
  'max-recall': buildPresetProfile('max-recall'),
};

export class ProfileValidationError extends Error {
  readonly details: string[];

  constructor(details: string[]) {
    super(details.join('; '));
    this.name = 'ProfileValidationError';
    this.details = details;
  }
}

function clampInt(val: unknown, fallback: number, min: number, max: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function sanitizeEngineList(
  raw: unknown,
  fallback: string[],
  validator: (id: string) => boolean = isKnownProviderId
): string[] {
  if (!Array.isArray(raw)) return [...fallback];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const id = item.trim().toLowerCase();
    if (!validator(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function sanitizeAiPool(raw: unknown, fallback?: AiPoolConfig): AiPoolConfig | undefined {
  if (!fallback) return undefined;
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const sub =
    typeof obj.coreFailureSubstitute === 'string' && isKnownProviderId(obj.coreFailureSubstitute)
      ? obj.coreFailureSubstitute.trim().toLowerCase()
      : fallback.coreFailureSubstitute;
  const pag =
    typeof obj.paginationFallback === 'string' && isKnownProviderId(obj.paginationFallback)
      ? obj.paginationFallback.trim().toLowerCase()
      : fallback.paginationFallback;

  return {
    slots: clampInt(obj.slots, fallback.slots, 0, 5),
    expandOnCoreFailure:
      typeof obj.expandOnCoreFailure === 'boolean'
        ? obj.expandOnCoreFailure
        : fallback.expandOnCoreFailure,
    ...(sub ? { coreFailureSubstitute: sub } : {}),
    ...(pag ? { paginationFallback: pag } : {}),
    strategy: EXECUTION_STRATEGIES.includes(obj.strategy as ExecutionStrategy)
      ? (obj.strategy as ExecutionStrategy)
      : fallback.strategy,
    selectionMode: SELECTION_MODES.includes(obj.selectionMode as SelectionMode)
      ? (obj.selectionMode as SelectionMode)
      : fallback.selectionMode,
    tier1Chain: sanitizeEngineList(obj.tier1Chain, fallback.tier1Chain),
    tier2Chain: sanitizeEngineList(obj.tier2Chain, fallback.tier2Chain),
    slotDeadlineMs: clampInt(obj.slotDeadlineMs, fallback.slotDeadlineMs, 500, 30_000),
    maxTier1Attempts: clampInt(obj.maxTier1Attempts, fallback.maxTier1Attempts, 0, 5),
    maxTier2Attempts: clampInt(obj.maxTier2Attempts, fallback.maxTier2Attempts, 0, 5),
  };
}

/**
 * Permissive reader used on disk startup and rollback: deep-merges `DEFAULT_SEARCH_PROFILE`
 * and strips unknown fields, removed engine IDs, and unsafe custom feeds without throwing.
 */
export function sanitizeProfileForRead(raw: unknown): SearchProfile {
  const base = cloneSearchProfile(DEFAULT_SEARCH_PROFILE);
  if (!raw || typeof raw !== 'object') return base;
  const src = raw as Record<string, unknown>;

  const rawCategories =
    src.categories && typeof src.categories === 'object'
      ? (src.categories as Record<string, unknown>)
      : {};

  for (const cat of ['all', 'code', 'science', 'news', 'images', 'videos'] as SearchCategory[]) {
    const rawCat =
      rawCategories[cat] && typeof rawCategories[cat] === 'object'
        ? (rawCategories[cat] as Record<string, unknown>)
        : {};
    const defCat = base.categories[cat];
    const aiPool = sanitizeAiPool(rawCat.aiPool, defCat.aiPool);
    base.categories[cat] = {
      activeEngines: sanitizeEngineList(rawCat.activeEngines, defCat.activeEngines),
      ...(aiPool ? { aiPool } : {}),
      ...(defCat.intentGating !== undefined
        ? {
            intentGating:
              typeof rawCat.intentGating === 'boolean' ? rawCat.intentGating : defCat.intentGating,
          }
        : {}),
      ...(defCat.signalGating !== undefined
        ? {
            signalGating:
              typeof rawCat.signalGating === 'boolean' ? rawCat.signalGating : defCat.signalGating,
          }
        : {}),
    };
  }

  const rawReader =
    src.reader && typeof src.reader === 'object' ? (src.reader as Record<string, unknown>) : {};
  base.reader = {
    strategy: EXECUTION_STRATEGIES.includes(rawReader.strategy as ExecutionStrategy)
      ? (rawReader.strategy as ExecutionStrategy)
      : base.reader.strategy,
    standardChain: sanitizeEngineList(rawReader.standardChain, base.reader.standardChain),
    jsCloudflareChain: sanitizeEngineList(
      rawReader.jsCloudflareChain,
      base.reader.jsCloudflareChain
    ),
    tier2Chain: sanitizeEngineList(rawReader.tier2Chain, base.reader.tier2Chain),
  };

  const rawNews =
    src.news && typeof src.news === 'object' ? (src.news as Record<string, unknown>) : {};
  const cleanFeeds: CustomFeedConfig[] = [];
  if (Array.isArray(rawNews.customFeeds)) {
    for (const feed of rawNews.customFeeds) {
      if (cleanFeeds.length >= 25) break;
      if (!feed || typeof feed !== 'object') continue;
      const item = feed as Record<string, unknown>;
      const validUrl = typeof item.url === 'string' ? validateFeedUrl(item.url) : null;
      if (!validUrl) continue;
      const name =
        typeof item.name === 'string' && item.name.trim()
          ? item.name.trim().slice(0, 80)
          : new URL(validUrl).hostname.replace(/^www\./, '');
      const topic =
        typeof item.topic === 'string' && item.topic.trim()
          ? item.topic.trim().slice(0, 40)
          : undefined;
      cleanFeeds.push({
        name,
        url: validUrl,
        ...(topic ? { topic } : {}),
        enabled: typeof item.enabled === 'boolean' ? item.enabled : true,
      });
    }
  }

  base.news = {
    region: VALID_SEARCH_REGIONS.includes(rawNews.region as SearchRegion)
      ? (rawNews.region as SearchRegion)
      : base.news.region,
    googleNewsDecode: VALID_GNEWS_DECODE_MODES.includes(
      rawNews.googleNewsDecode as GoogleNewsDecodeMode
    )
      ? (rawNews.googleNewsDecode as GoogleNewsDecodeMode)
      : base.news.googleNewsDecode,
    maxGoogleNewsDecodes: clampInt(rawNews.maxGoogleNewsDecodes, base.news.maxGoogleNewsDecodes, 0, 25),
    substackSearch:
      typeof rawNews.substackSearch === 'boolean'
        ? rawNews.substackSearch
        : base.news.substackSearch,
    runOnEmptyQuery:
      typeof rawNews.runOnEmptyQuery === 'boolean'
        ? rawNews.runOnEmptyQuery
        : base.news.runOnEmptyQuery,
    customFeeds: cleanFeeds,
  };

  const rawFusion =
    src.fusion && typeof src.fusion === 'object' ? (src.fusion as Record<string, unknown>) : {};
  const weights = { ...base.fusion.engineWeights };
  if (rawFusion.engineWeights && typeof rawFusion.engineWeights === 'object') {
    for (const [k, v] of Object.entries(rawFusion.engineWeights as Record<string, unknown>)) {
      const id = k.trim().toLowerCase();
      if (!isValidEngineOrWireId(id)) continue;
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 5) {
        weights[id] = v;
      }
    }
  }

  const families = { ...base.fusion.engineFamilies };
  if (rawFusion.engineFamilies && typeof rawFusion.engineFamilies === 'object') {
    for (const [k, v] of Object.entries(rawFusion.engineFamilies as Record<string, unknown>)) {
      const id = k.trim().toLowerCase();
      if (!isValidEngineOrWireId(id)) continue;
      if (typeof v === 'string' && v.trim()) {
        families[id] = v.trim().toLowerCase().slice(0, 64);
      }
    }
  }

  base.fusion = {
    method: FUSION_METHODS.includes(rawFusion.method as FusionMethod)
      ? (rawFusion.method as FusionMethod)
      : base.fusion.method,
    rrfK: clampInt(rawFusion.rrfK, base.fusion.rrfK, 1, 200),
    engineWeights: weights,
    engineFamilies: families,
  };

  return base;
}

function validateStringArrayIds(
  arr: unknown,
  pathLabel: string,
  errors: string[],
  validator: (id: string) => boolean = isKnownProviderId
): void {
  if (arr === undefined) return;
  if (!Array.isArray(arr)) {
    errors.push(`${pathLabel} must be an array`);
    return;
  }
  for (const item of arr) {
    if (typeof item !== 'string' || !validator(item)) {
      errors.push(`Unknown engine ID in ${pathLabel}: ${String(item)}`);
    }
  }
}

/**
 * Strict validator invoked on explicit writes (`PUT /api/config`, `pharol config set/import/edit`).
 * Rejects unknown engine IDs, invalid feed URLs (SSRF), or `customFeeds.length > 25`.
 */
export function validateProfileForWrite(raw: unknown): SearchProfile {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ProfileValidationError(['Profile payload must be a JSON object']);
  }

  const obj = raw as Record<string, unknown>;
  if (obj.version !== undefined && obj.version !== 1) {
    errors.push(`Unsupported profile version: ${String(obj.version)}`);
  }

  if (obj.categories !== undefined) {
    if (!obj.categories || typeof obj.categories !== 'object' || Array.isArray(obj.categories)) {
      errors.push('categories must be an object');
    } else {
      const cats = obj.categories as Record<string, unknown>;
      for (const [catKey, catVal] of Object.entries(cats)) {
        if (!['all', 'code', 'science', 'news', 'images', 'videos'].includes(catKey)) {
          errors.push(`Unknown category: ${catKey}`);
          continue;
        }
        if (!catVal || typeof catVal !== 'object' || Array.isArray(catVal)) {
          errors.push(`categories.${catKey} must be an object`);
          continue;
        }
        const catObj = catVal as Record<string, unknown>;
        validateStringArrayIds(catObj.activeEngines, `categories.${catKey}.activeEngines`, errors);
        if (catObj.aiPool !== undefined) {
          if (!catObj.aiPool || typeof catObj.aiPool !== 'object' || Array.isArray(catObj.aiPool)) {
            errors.push(`categories.${catKey}.aiPool must be an object`);
          } else {
            const pool = catObj.aiPool as Record<string, unknown>;
            if (pool.strategy !== undefined && !EXECUTION_STRATEGIES.includes(pool.strategy as ExecutionStrategy)) {
              errors.push(`Invalid strategy in categories.${catKey}.aiPool: ${String(pool.strategy)}`);
            }
            if (pool.selectionMode !== undefined && !SELECTION_MODES.includes(pool.selectionMode as SelectionMode)) {
              errors.push(`Invalid selectionMode in categories.${catKey}.aiPool: ${String(pool.selectionMode)}`);
            }
            validateStringArrayIds(pool.tier1Chain, `categories.${catKey}.aiPool.tier1Chain`, errors);
            validateStringArrayIds(pool.tier2Chain, `categories.${catKey}.aiPool.tier2Chain`, errors);
            if (
              pool.coreFailureSubstitute !== undefined &&
              (typeof pool.coreFailureSubstitute !== 'string' || !isKnownProviderId(pool.coreFailureSubstitute))
            ) {
              errors.push(`Unknown coreFailureSubstitute: ${String(pool.coreFailureSubstitute)}`);
            }
            if (
              pool.paginationFallback !== undefined &&
              (typeof pool.paginationFallback !== 'string' || !isKnownProviderId(pool.paginationFallback))
            ) {
              errors.push(`Unknown paginationFallback: ${String(pool.paginationFallback)}`);
            }
          }
        }
      }
    }
  }

  if (obj.reader !== undefined) {
    if (!obj.reader || typeof obj.reader !== 'object' || Array.isArray(obj.reader)) {
      errors.push('reader must be an object');
    } else {
      const r = obj.reader as Record<string, unknown>;
      if (r.strategy !== undefined && !EXECUTION_STRATEGIES.includes(r.strategy as ExecutionStrategy)) {
        errors.push(`Invalid reader.strategy: ${String(r.strategy)}`);
      }
      validateStringArrayIds(r.standardChain, 'reader.standardChain', errors);
      validateStringArrayIds(r.jsCloudflareChain, 'reader.jsCloudflareChain', errors);
      validateStringArrayIds(r.tier2Chain, 'reader.tier2Chain', errors);
    }
  }

  if (obj.news !== undefined) {
    if (!obj.news || typeof obj.news !== 'object' || Array.isArray(obj.news)) {
      errors.push('news must be an object');
    } else {
      const n = obj.news as Record<string, unknown>;
      if (n.region !== undefined && !VALID_SEARCH_REGIONS.includes(n.region as SearchRegion)) {
        errors.push(`Invalid news.region: ${String(n.region)}`);
      }
      if (
        n.googleNewsDecode !== undefined &&
        !VALID_GNEWS_DECODE_MODES.includes(n.googleNewsDecode as GoogleNewsDecodeMode)
      ) {
        errors.push(`Invalid news.googleNewsDecode: ${String(n.googleNewsDecode)}`);
      }
      if (n.customFeeds !== undefined) {
        if (!Array.isArray(n.customFeeds)) {
          errors.push('news.customFeeds must be an array');
        } else {
          if (n.customFeeds.length > 25) {
            errors.push('news.customFeeds cannot exceed 25 feeds');
          }
          n.customFeeds.forEach((feed, idx) => {
            if (!feed || typeof feed !== 'object') {
              errors.push(`news.customFeeds[${idx}] must be an object`);
              return;
            }
            const url = (feed as { url?: unknown }).url;
            if (typeof url !== 'string' || !validateFeedUrl(url)) {
              errors.push(`Invalid or blocked feed URL at news.customFeeds[${idx}]`);
            }
          });
        }
      }
    }
  }

  if (obj.fusion !== undefined) {
    if (!obj.fusion || typeof obj.fusion !== 'object' || Array.isArray(obj.fusion)) {
      errors.push('fusion must be an object');
    } else {
      const f = obj.fusion as Record<string, unknown>;
      if (f.method !== undefined && !FUSION_METHODS.includes(f.method as FusionMethod)) {
        errors.push(`Invalid fusion.method: ${String(f.method)}`);
      }
      if (f.rrfK !== undefined && (typeof f.rrfK !== 'number' || !Number.isFinite(f.rrfK) || f.rrfK < 1)) {
        errors.push(`Invalid fusion.rrfK: ${String(f.rrfK)}`);
      }
      if (f.engineWeights && typeof f.engineWeights === 'object') {
        for (const [k, v] of Object.entries(f.engineWeights as Record<string, unknown>)) {
          if (!isValidEngineOrWireId(k)) {
            errors.push(`Unknown engine ID in fusion.engineWeights: ${k}`);
          } else if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 5) {
            errors.push(`Invalid weight for ${k}: ${String(v)}`);
          }
        }
      }
      if (f.engineFamilies && typeof f.engineFamilies === 'object') {
        for (const k of Object.keys(f.engineFamilies as Record<string, unknown>)) {
          if (!isValidEngineOrWireId(k)) {
            errors.push(`Unknown engine ID in fusion.engineFamilies: ${k}`);
          }
        }
      }
    }
  }

  if (errors.length > 0) {
    throw new ProfileValidationError(errors);
  }

  return sanitizeProfileForRead(raw);
}

function coercePathValue(current: unknown, rawValue: unknown): unknown {
  if (typeof rawValue !== 'string') return rawValue;
  const trimmed = rawValue.trim();

  if (Array.isArray(current)) {
    if (trimmed.startsWith('[')) {
      return JSON.parse(trimmed) as unknown;
    }
    if (!trimmed) return [];
    return trimmed
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  if (typeof current === 'boolean') {
    if (trimmed === 'true') return true;
    if (trimmed === 'false') return false;
    throw new ProfileValidationError([`Expected boolean ("true" | "false"), got "${rawValue}"`]);
  }

  if (typeof current === 'number') {
    const num = Number(trimmed);
    if (!Number.isFinite(num)) {
      throw new ProfileValidationError([`Expected finite number, got "${rawValue}"`]);
    }
    return num;
  }

  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return JSON.parse(trimmed) as unknown;
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

const DISALLOWED_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Sets a dot-delimited profile path (e.g. `fusion.method`, `categories.all.aiPool.tier1Chain`),
 * coercing booleans, finite numbers, JSON arrays, or comma-separated `string[]` values,
 * then strictly validates via `validateProfileForWrite`.
 */
export function setProfilePath(
  profile: SearchProfile,
  dotPath: string,
  rawValue: unknown
): SearchProfile {
  const segments = dotPath
    .split('.')
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length === 0 || segments.some((seg) => DISALLOWED_SEGMENTS.has(seg))) {
    throw new ProfileValidationError([`Invalid profile path: ${dotPath}`]);
  }

  const clone = cloneSearchProfile(profile) as unknown as Record<string, unknown>;
  let cursor: Record<string, unknown> = clone;

  for (let i = 0; i < segments.length - 1; i++) {
    const seg = segments[i];
    const next = cursor[seg];
    if (!next || typeof next !== 'object' || Array.isArray(next)) {
      throw new ProfileValidationError([`Unknown profile path: ${dotPath}`]);
    }
    cursor = next as Record<string, unknown>;
  }

  const leaf = segments[segments.length - 1];
  if (!(leaf in cursor)) {
    throw new ProfileValidationError([`Unknown profile field: ${dotPath}`]);
  }

  cursor[leaf] = coercePathValue(cursor[leaf], rawValue);
  return validateProfileForWrite(clone);
}

/**
 * Merges a preset/override patch onto a base `SearchProfile` in memory (per-request scope).
 */
export function applyPolicyOverrides(
  base: SearchProfile,
  overrides?: SearchPolicyOverrides,
  category?: SearchCategory
): SearchProfile {
  let effective = cloneSearchProfile(base);

  if (overrides?.profile && overrides.profile in PROFILE_PRESETS) {
    effective = cloneSearchProfile(PROFILE_PRESETS[overrides.profile as ProfilePresetName]);
  }

  if (overrides?.profilePatch) {
    const mergedRaw = {
      ...effective,
      ...overrides.profilePatch,
      categories: {
        ...effective.categories,
        ...(overrides.profilePatch.categories ?? {}),
      },
      reader: {
        ...effective.reader,
        ...(overrides.profilePatch.reader ?? {}),
      },
      news: {
        ...effective.news,
        ...(overrides.profilePatch.news ?? {}),
      },
      fusion: {
        ...effective.fusion,
        ...(overrides.profilePatch.fusion ?? {}),
      },
    };
    effective = sanitizeProfileForRead(mergedRaw);
  }

  if (overrides?.fusion && FUSION_METHODS.includes(overrides.fusion)) {
    effective.fusion.method = overrides.fusion;
  }

  if (overrides?.strategy && EXECUTION_STRATEGIES.includes(overrides.strategy)) {
    const targetCats: SearchCategory[] = category
      ? [category]
      : ['all', 'code', 'science', 'news', 'images', 'videos'];
    for (const cat of targetCats) {
      const pool = effective.categories[cat].aiPool;
      if (pool) pool.strategy = overrides.strategy;
    }
    if (!category) {
      effective.reader.strategy = overrides.strategy;
    }
  }

  if (Array.isArray(overrides?.tier1) && overrides.tier1.length > 0) {
    const cleanedTier1 = sanitizeEngineList(overrides.tier1, []);
    if (cleanedTier1.length > 0) {
      const targetCat = category ?? 'all';
      const pool = effective.categories[targetCat].aiPool;
      if (pool) pool.tier1Chain = cleanedTier1;
    }
  }

  if (overrides?.noAi) {
    const targetCats: SearchCategory[] = category
      ? [category]
      : ['all', 'code', 'science', 'news', 'images', 'videos'];
    for (const cat of targetCats) {
      const pool = effective.categories[cat].aiPool;
      if (pool) pool.slots = 0;
    }
  }

  if (Array.isArray(overrides?.engines) && overrides.engines.length > 0 && category) {
    const cleanedEngines = sanitizeEngineList(overrides.engines, []);
    if (cleanedEngines.length > 0) {
      effective.categories[category].activeEngines = cleanedEngines;
    }
  }

  return effective;
}

/**
 * Parses and validates per-request policy overrides from URL query parameters.
 * Returns `{ error }` on invalid enum/provider values so routes fail closed with HTTP 400.
 */
export function parsePolicyOverridesFromParams(
  params: URLSearchParams
): { overrides?: SearchPolicyOverrides; error?: string } {
  const overrides: SearchPolicyOverrides = {};
  let hasAny = false;

  const fusionRaw = params.get('fusion')?.trim().toLowerCase();
  if (fusionRaw) {
    if (!FUSION_METHODS.includes(fusionRaw as FusionMethod)) {
      return {
        error: `Invalid fusion method "${fusionRaw}". Expected one of: ${FUSION_METHODS.join(', ')}`,
      };
    }
    overrides.fusion = fusionRaw as FusionMethod;
    hasAny = true;
  }

  const strategyRaw = params.get('strategy')?.trim().toLowerCase();
  if (strategyRaw) {
    if (!EXECUTION_STRATEGIES.includes(strategyRaw as ExecutionStrategy)) {
      return {
        error: `Invalid execution strategy "${strategyRaw}". Expected one of: ${EXECUTION_STRATEGIES.join(', ')}`,
      };
    }
    overrides.strategy = strategyRaw as ExecutionStrategy;
    hasAny = true;
  }

  const tier1Raw = params.get('tier1')?.trim();
  if (tier1Raw) {
    const ids = tier1Raw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (ids.length === 0) {
      return { error: 'Invalid tier1 parameter: provide at least one provider ID' };
    }
    const unknown = ids.find((id) => !isKnownProviderId(id));
    if (unknown) {
      return { error: `Unknown tier1 provider ID "${unknown}"` };
    }
    overrides.tier1 = Array.from(new Set(ids));
    hasAny = true;
  }

  const noAiRaw = params.get('noAi')?.trim().toLowerCase();
  if (noAiRaw !== undefined && noAiRaw !== '') {
    if (noAiRaw === 'true' || noAiRaw === '1') {
      overrides.noAi = true;
    } else if (noAiRaw === 'false' || noAiRaw === '0') {
      overrides.noAi = false;
    } else {
      return { error: `Invalid noAi value "${noAiRaw}". Expected true, false, 1, or 0` };
    }
    hasAny = true;
  }

  const profileRaw = params.get('profile')?.trim().toLowerCase();
  if (profileRaw) {
    if (!Object.hasOwn(PROFILE_PRESETS, profileRaw)) {
      return {
        error: `Unknown profile preset "${profileRaw}". Expected one of: balanced, zero-ai, max-recall`,
      };
    }
    overrides.profile = profileRaw;
    hasAny = true;
  }

  return hasAny ? { overrides } : {};
}

/**
 * Parses and validates per-request policy overrides from MCP tool arguments.
 * Returns `{ error }` so MCP callers receive JSON-RPC `-32602` Invalid params.
 */
export function parsePolicyOverridesFromArgs(
  args: Record<string, unknown>
): { overrides?: SearchPolicyOverrides; error?: string } {
  const overrides: SearchPolicyOverrides = {};
  let hasAny = false;

  if (args.fusion !== undefined) {
    const val = typeof args.fusion === 'string' ? args.fusion.trim().toLowerCase() : '';
    if (!FUSION_METHODS.includes(val as FusionMethod)) {
      return {
        error: `Invalid params: fusion must be one of ${FUSION_METHODS.join(', ')}`,
      };
    }
    overrides.fusion = val as FusionMethod;
    hasAny = true;
  }

  if (args.strategy !== undefined) {
    const val = typeof args.strategy === 'string' ? args.strategy.trim().toLowerCase() : '';
    if (!EXECUTION_STRATEGIES.includes(val as ExecutionStrategy)) {
      return {
        error: `Invalid params: strategy must be one of ${EXECUTION_STRATEGIES.join(', ')}`,
      };
    }
    overrides.strategy = val as ExecutionStrategy;
    hasAny = true;
  }

  if (args.tier1 !== undefined) {
    const list = Array.isArray(args.tier1)
      ? args.tier1
      : typeof args.tier1 === 'string'
      ? args.tier1.split(',')
      : null;
    if (!list || list.some((item) => typeof item !== 'string')) {
      return { error: 'Invalid params: tier1 must be an array of provider IDs' };
    }
    const ids = list.map((s) => String(s).trim().toLowerCase()).filter(Boolean);
    const unknown = ids.find((id) => !isKnownProviderId(id));
    if (unknown || ids.length === 0) {
      return { error: `Invalid params: unknown tier1 provider ID${unknown ? ` "${unknown}"` : ''}` };
    }
    overrides.tier1 = Array.from(new Set(ids));
    hasAny = true;
  }

  if (args.engines !== undefined) {
    if (!Array.isArray(args.engines) || args.engines.some((item) => typeof item !== 'string')) {
      return { error: 'Invalid params: engines must be an array of engine IDs' };
    }
    const ids = args.engines.map((s) => s.trim().toLowerCase()).filter(Boolean);
    const unknown = ids.find((id) => !isValidEngineOrWireId(id));
    if (unknown) {
      return { error: `Invalid params: unknown engine ID "${unknown}"` };
    }
    if (ids.length > 0) {
      overrides.engines = Array.from(new Set(ids));
      hasAny = true;
    }
  }

  if (args.noAi !== undefined) {
    if (typeof args.noAi !== 'boolean') {
      return { error: 'Invalid params: noAi must be a boolean' };
    }
    overrides.noAi = args.noAi;
    hasAny = true;
  }

  if (args.profile !== undefined) {
    const val = typeof args.profile === 'string' ? args.profile.trim().toLowerCase() : '';
    if (!Object.hasOwn(PROFILE_PRESETS, val)) {
      return { error: 'Invalid params: profile must be one of balanced, zero-ai, max-recall' };
    }
    overrides.profile = val;
    hasAny = true;
  }

  return hasAny ? { overrides } : {};
}
