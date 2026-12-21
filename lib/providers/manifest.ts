import type { SearchCategory, UserProviderConfig } from '../search-types';

export type ProviderKind = 'web' | 'ai' | 'code' | 'science' | 'news' | 'media' | 'reader';

export type ProviderCategoryScope = SearchCategory | 'reader';

export interface ProviderSpec {
  id: string;
  label: string;
  kind: ProviderKind;
  categories: ProviderCategoryScope[];
  envKey?: string;
  /** Canonical key in `/api/capabilities` `envKeysActive` when distinct from `id`. */
  capabilityKey?: string;
  userConfigField?: keyof UserProviderConfig;
  headerName?: string;
  supportsKeyless: boolean;
  supportsKeyed: boolean;
  engineFamily: string;
  defaultWeight: number;
  tier2AllowanceRank?: number;
  explicitOnly?: boolean;
  rateMeta: {
    keyless?: string;
    keyed?: string;
  };
}

/**
 * Single-source browser-safe provider manifest (zero Next.js, React, or `node:*` imports).
 */
export const PROVIDER_MANIFEST: readonly ProviderSpec[] = [
  // AI Providers (9)
  {
    id: 'keenable',
    label: 'Keenable',
    kind: 'ai',
    categories: ['all', 'code', 'science', 'news', 'reader'],
    envKey: 'KEENABLE_API_KEY',
    userConfigField: 'keenableApiKey',
    headerName: 'x-pharol-keenable-key',
    supportsKeyless: true,
    supportsKeyed: true,
    engineFamily: 'keenable',
    defaultWeight: 1.16,
    tier2AllowanceRank: 1,
    rateMeta: { keyless: '1,000 req/hr per-IP', keyed: '100k req/mo free tier' },
  },
  {
    id: 'jina-search',
    label: 'Jina Search',
    kind: 'ai',
    categories: ['all', 'science', 'images'],
    envKey: 'JINA_API_KEY',
    capabilityKey: 'jina',
    userConfigField: 'jinaApiKey',
    headerName: 'x-pharol-jina-key',
    supportsKeyless: false,
    supportsKeyed: true,
    engineFamily: 'jina',
    defaultWeight: 1.0,
    tier2AllowanceRank: 2,
    rateMeta: { keyed: '10M tokens free tier' },
  },
  {
    id: 'tavily',
    label: 'Tavily',
    kind: 'ai',
    categories: ['all', 'reader'],
    envKey: 'TAVILY_API_KEY',
    userConfigField: 'tavilyApiKey',
    headerName: 'x-pharol-tavily-key',
    supportsKeyless: true,
    supportsKeyed: true,
    engineFamily: 'tavily',
    defaultWeight: 1.2,
    tier2AllowanceRank: 3,
    rateMeta: { keyless: 'REST X-Tavily-Access-Mode: keyless', keyed: '1,000 req/mo free tier' },
  },
  {
    id: 'firecrawl',
    label: 'Firecrawl',
    kind: 'ai',
    categories: ['all', 'images', 'reader'],
    envKey: 'FIRECRAWL_API_KEY',
    userConfigField: 'firecrawlApiKey',
    headerName: 'x-pharol-firecrawl-key',
    supportsKeyless: true,
    supportsKeyed: true,
    engineFamily: 'firecrawl',
    defaultWeight: 1.16,
    tier2AllowanceRank: 4,
    rateMeta: { keyless: 'Per-IP REST /v2', keyed: '500–1,000 credits free tier' },
  },
  {
    id: 'exa',
    label: 'Exa',
    kind: 'ai',
    categories: ['all', 'code', 'science', 'news', 'reader'],
    envKey: 'EXA_API_KEY',
    userConfigField: 'exaApiKey',
    headerName: 'x-pharol-exa-key',
    supportsKeyless: true,
    supportsKeyed: true,
    engineFamily: 'exa',
    defaultWeight: 1.22,
    tier2AllowanceRank: 5,
    rateMeta: { keyless: '150 req/day <= 2 QPS (pinned tools)', keyed: 'Free credit tier' },
  },
  {
    id: 'you',
    label: 'You.com',
    kind: 'ai',
    categories: ['all', 'reader'],
    envKey: 'YOU_API_KEY',
    userConfigField: 'youApiKey',
    headerName: 'x-pharol-you-key',
    supportsKeyless: true,
    supportsKeyed: true,
    engineFamily: 'you',
    defaultWeight: 1.15,
    tier2AllowanceRank: 6,
    rateMeta: { keyless: '100 req/day MCP /mcp/free', keyed: 'Free API credits' },
  },
  {
    id: 'parallel',
    label: 'Parallel',
    kind: 'ai',
    categories: ['all', 'code', 'science', 'images', 'reader'],
    envKey: 'PARALLEL_API_KEY',
    userConfigField: 'parallelApiKey',
    headerName: 'x-pharol-parallel-key',
    supportsKeyless: true,
    supportsKeyed: true,
    engineFamily: 'parallel',
    defaultWeight: 1.2,
    tier2AllowanceRank: 7,
    rateMeta: { keyless: 'Mcp-Session-Id >= 1.5s spacing', keyed: 'Free API tier' },
  },
  {
    id: 'tinyfish',
    label: 'TinyFish',
    kind: 'ai',
    categories: ['all', 'news'],
    envKey: 'TINYFISH_API_KEY',
    userConfigField: 'tinyfishApiKey',
    headerName: 'x-pharol-tinyfish-key',
    supportsKeyless: true,
    supportsKeyed: true,
    engineFamily: 'tinyfish',
    defaultWeight: 1.14,
    tier2AllowanceRank: 8,
    rateMeta: { keyless: 'X-TinyFish-Access-Mode: keyless', keyed: 'Free API tier' },
  },
  {
    id: 'jina-reader',
    label: 'Jina Reader',
    kind: 'reader',
    categories: ['reader'],
    envKey: 'JINA_API_KEY',
    capabilityKey: 'jina',
    userConfigField: 'jinaApiKey',
    headerName: 'x-pharol-jina-key',
    supportsKeyless: true,
    supportsKeyed: true,
    engineFamily: 'jina',
    defaultWeight: 1.0,
    rateMeta: { keyless: '20 req/min dedicated r.jina.ai bucket', keyed: '500 RPM with JINA_API_KEY' },
  },

  // Web Providers (3)
  {
    id: 'duckduckgo',
    label: 'DuckDuckGo',
    kind: 'web',
    categories: ['all', 'images', 'videos'],
    supportsKeyless: true,
    supportsKeyed: false,
    engineFamily: 'duckduckgo',
    defaultWeight: 1.25,
    rateMeta: { keyless: '20 RPM token bucket via firefox144' },
  },
  {
    id: 'wikipedia',
    label: 'Wikipedia',
    kind: 'web',
    categories: ['all', 'science', 'reader'],
    supportsKeyless: true,
    supportsKeyed: false,
    engineFamily: 'wikipedia',
    defaultWeight: 1.18,
    rateMeta: { keyless: 'Open Wikimedia REST API' },
  },
  {
    id: 'marginalia',
    label: 'Marginalia',
    kind: 'web',
    categories: ['all'],
    envKey: 'MARGINALIA_API_KEY',
    userConfigField: 'marginaliaApiKey',
    headerName: 'x-pharol-marginalia-key',
    supportsKeyless: true,
    supportsKeyed: true,
    engineFamily: 'marginalia',
    defaultWeight: 0.92,
    rateMeta: { keyless: 'API-Key: public on api2.marginalia-search.com', keyed: 'Free personal API key' },
  },

  // Code Providers (11)
  {
    id: 'github',
    label: 'GitHub',
    kind: 'code',
    categories: ['code', 'reader'],
    envKey: 'GITHUB_TOKEN',
    userConfigField: 'githubToken',
    headerName: 'x-pharol-github-token',
    supportsKeyless: true,
    supportsKeyed: true,
    engineFamily: 'github',
    defaultWeight: 1.14,
    rateMeta: { keyless: 'Unauthenticated REST search', keyed: '5,000 req/hr with GITHUB_TOKEN' },
  },
  {
    id: 'stackoverflow',
    label: 'Stack Overflow',
    kind: 'code',
    categories: ['code'],
    supportsKeyless: true,
    supportsKeyed: false,
    engineFamily: 'stackoverflow',
    defaultWeight: 1.12,
    rateMeta: { keyless: 'Stack Exchange v2.3 API' },
  },
  {
    id: 'grep-app',
    label: 'grep.app',
    kind: 'code',
    categories: ['code'],
    supportsKeyless: true,
    supportsKeyed: false,
    engineFamily: 'grep-app',
    defaultWeight: 1.1,
    rateMeta: { keyless: 'Public JSON API via firefox144' },
  },
  {
    id: 'context7',
    label: 'Context7',
    kind: 'code',
    categories: ['code'],
    envKey: 'CONTEXT7_API_KEY',
    userConfigField: 'context7ApiKey',
    headerName: 'x-pharol-context7-key',
    supportsKeyless: true,
    supportsKeyed: true,
    engineFamily: 'context7',
    defaultWeight: 1.24,
    rateMeta: { keyless: 'Public REST search', keyed: 'Free Context7 key' },
  },
  {
    id: 'deepwiki',
    label: 'DeepWiki',
    kind: 'code',
    categories: ['code', 'reader'],
    userConfigField: 'openDeepWikiUrl',
    headerName: 'x-pharol-opendeepwiki-url',
    supportsKeyless: true,
    supportsKeyed: false,
    engineFamily: 'deepwiki',
    defaultWeight: 1.2,
    rateMeta: { keyless: 'Public DeepWiki MCP / optional OpenDeepWiki URL' },
  },
  {
    id: 'gitmcp',
    label: 'GitMCP',
    kind: 'code',
    categories: ['code'],
    supportsKeyless: true,
    supportsKeyed: false,
    engineFamily: 'gitmcp',
    defaultWeight: 1.22,
    rateMeta: { keyless: '0-call deterministic card link' },
  },
  {
    id: 'npm',
    label: 'npm',
    kind: 'code',
    categories: ['code'],
    supportsKeyless: true,
    supportsKeyed: false,
    engineFamily: 'npm',
    defaultWeight: 1.08,
    rateMeta: { keyless: 'registry.npmjs.org search API' },
  },
  {
    id: 'crates',
    label: 'Crates.io',
    kind: 'code',
    categories: ['code'],
    supportsKeyless: true,
    supportsKeyed: false,
    engineFamily: 'crates',
    defaultWeight: 1.08,
    rateMeta: { keyless: 'crates.io search API' },
  },
  {
    id: 'pypi',
    label: 'PyPI',
    kind: 'code',
    categories: ['code'],
    supportsKeyless: true,
    supportsKeyed: false,
    engineFamily: 'pypi',
    defaultWeight: 1.08,
    rateMeta: { keyless: 'PyPI JSON API' },
  },
  {
    id: 'mdn',
    label: 'MDN Web Docs',
    kind: 'code',
    categories: ['code'],
    supportsKeyless: true,
    supportsKeyed: false,
    engineFamily: 'mdn',
    defaultWeight: 1.2,
    rateMeta: { keyless: 'MDN search API' },
  },
  {
    id: 'hackernews',
    label: 'Hacker News',
    kind: 'code',
    categories: ['code', 'news'],
    supportsKeyless: true,
    supportsKeyed: false,
    engineFamily: 'hackernews',
    defaultWeight: 0.98,
    rateMeta: { keyless: 'HN Algolia search API' },
  },

  // Science Providers (11)
  {
    id: 'openalex',
    label: 'OpenAlex',
    kind: 'science',
    categories: ['science'],
    envKey: 'OPENALEX_API_KEY',
    userConfigField: 'openAlexApiKey',
    headerName: 'x-pharol-openalex-key',
    supportsKeyless: true,
    supportsKeyed: true,
    engineFamily: 'openalex',
    defaultWeight: 1.2,
    rateMeta: { keyless: '$0.10/day virtual (~100/day)', keyed: '$1.00/day free key (~1,000/day)' },
  },
  {
    id: 'europepmc',
    label: 'Europe PMC',
    kind: 'science',
    categories: ['science'],
    supportsKeyless: true,
    supportsKeyed: false,
    engineFamily: 'europepmc',
    defaultWeight: 1.16,
    rateMeta: { keyless: 'Open REST search' },
  },
  {
    id: 'crossref',
    label: 'CrossRef',
    kind: 'science',
    categories: ['science'],
    supportsKeyless: true,
    supportsKeyed: false,
    engineFamily: 'crossref',
    defaultWeight: 1.05,
    rateMeta: { keyless: 'Open REST polite pool' },
  },
  {
    id: 'arxiv',
    label: 'arXiv',
    kind: 'science',
    categories: ['science', 'reader'],
    supportsKeyless: true,
    supportsKeyed: false,
    engineFamily: 'arxiv',
    defaultWeight: 1.12,
    rateMeta: { keyless: 'Export Atom API (403/429 -> 15 min cooldown)' },
  },
  {
    id: 'semanticscholar',
    label: 'Semantic Scholar',
    kind: 'science',
    categories: ['science'],
    envKey: 'SEMANTIC_SCHOLAR_API_KEY',
    userConfigField: 'semanticScholarApiKey',
    headerName: 'x-pharol-s2-key',
    supportsKeyless: true,
    supportsKeyed: true,
    engineFamily: 'semanticscholar',
    defaultWeight: 1.22,
    rateMeta: { keyless: 'Signal-gated public REST', keyed: 'Free API key' },
  },
  {
    id: 'inspire',
    label: 'INSPIRE-HEP',
    kind: 'science',
    categories: ['science'],
    supportsKeyless: true,
    supportsKeyed: false,
    engineFamily: 'inspire',
    defaultWeight: 1.08,
    rateMeta: { keyless: 'Open physics literature API' },
  },
  {
    id: 'hal',
    label: 'HAL',
    kind: 'science',
    categories: ['science'],
    supportsKeyless: true,
    supportsKeyed: false,
    engineFamily: 'hal',
    defaultWeight: 1.04,
    rateMeta: { keyless: 'Open French/multilingual archive API' },
  },
  {
    id: 'pubmed',
    label: 'PubMed',
    kind: 'science',
    categories: ['science'],
    supportsKeyless: true,
    supportsKeyed: false,
    engineFamily: 'pubmed',
    defaultWeight: 1.14,
    explicitOnly: true,
    rateMeta: { keyless: 'NCBI E-utilities (explicit/search_papers only)' },
  },
  {
    id: 'openaire',
    label: 'OpenAIRE',
    kind: 'science',
    categories: ['science'],
    supportsKeyless: true,
    supportsKeyed: false,
    engineFamily: 'openaire',
    defaultWeight: 1.14,
    explicitOnly: true,
    rateMeta: { keyless: 'OpenAIRE Graph API (explicit/search_papers only)' },
  },
  {
    id: 'datacite',
    label: 'DataCite',
    kind: 'science',
    categories: ['science'],
    supportsKeyless: true,
    supportsKeyed: false,
    engineFamily: 'datacite',
    defaultWeight: 1.04,
    explicitOnly: true,
    rateMeta: { keyless: 'DataCite REST API (explicit !dataset/search_papers)' },
  },
  {
    id: 'core',
    label: 'CORE',
    kind: 'science',
    categories: ['science'],
    envKey: 'CORE_API_KEY',
    userConfigField: 'coreApiKey',
    headerName: 'x-pharol-core-key',
    supportsKeyless: false,
    supportsKeyed: true,
    engineFamily: 'core',
    defaultWeight: 1.12,
    explicitOnly: true,
    rateMeta: { keyed: 'Free CORE v3 API key' },
  },

  // News Providers (4)
  {
    id: 'google-news',
    label: 'Google News',
    kind: 'news',
    categories: ['all', 'news'],
    supportsKeyless: true,
    supportsKeyed: false,
    engineFamily: 'google-news',
    defaultWeight: 1.1,
    rateMeta: { keyless: 'Localized RSS + bounded Fbv4je hybrid decode' },
  },
  {
    id: 'bing-news',
    label: 'Bing News',
    kind: 'news',
    categories: ['all', 'news'],
    supportsKeyless: true,
    supportsKeyed: false,
    engineFamily: 'bing-news-index',
    defaultWeight: 1.1,
    rateMeta: { keyless: 'Bing News RSS feed' },
  },
  {
    id: 'duckduckgo-news',
    label: 'DuckDuckGo News',
    kind: 'news',
    categories: ['news'],
    supportsKeyless: true,
    supportsKeyed: false,
    engineFamily: 'bing-news-index',
    defaultWeight: 1.12,
    rateMeta: { keyless: 'DuckDuckGo news endpoint' },
  },
  {
    id: 'substack',
    label: 'Substack',
    kind: 'news',
    categories: ['news'],
    supportsKeyless: true,
    supportsKeyed: false,
    engineFamily: 'substack',
    defaultWeight: 1.1,
    rateMeta: { keyless: 'Substack search JSON via firefox144' },
  },

  // Media Providers (4)
  {
    id: 'openverse',
    label: 'Openverse',
    kind: 'media',
    categories: ['images'],
    supportsKeyless: true,
    supportsKeyed: false,
    engineFamily: 'openverse',
    defaultWeight: 1.05,
    rateMeta: { keyless: 'Openverse CC media API' },
  },
  {
    id: 'wikimedia',
    label: 'Wikimedia Commons',
    kind: 'media',
    categories: ['images'],
    supportsKeyless: true,
    supportsKeyed: false,
    engineFamily: 'wikimedia',
    defaultWeight: 1.0,
    rateMeta: { keyless: 'Wikimedia Commons API' },
  },
  {
    id: 'youtube',
    label: 'YouTube',
    kind: 'media',
    categories: ['videos'],
    supportsKeyless: true,
    supportsKeyed: false,
    engineFamily: 'youtube',
    defaultWeight: 1.05,
    rateMeta: { keyless: 'YouTube public HTML/oEmbed extraction' },
  },
  {
    id: 'internet-archive',
    label: 'Internet Archive',
    kind: 'media',
    categories: ['videos'],
    supportsKeyless: true,
    supportsKeyed: false,
    engineFamily: 'internet-archive',
    defaultWeight: 0.95,
    rateMeta: { keyless: 'archive.org advancedsearch JSON API' },
  },
] as const;

const SPEC_BY_ID = new Map<string, ProviderSpec>(
  PROVIDER_MANIFEST.map((spec) => [spec.id, spec])
);

export interface UserConfigFieldSpec {
  id: string;
  label: string;
  userConfigField: keyof UserProviderConfig;
  headerName: string;
  envKey?: string;
  rateMeta: ProviderSpec['rateMeta'];
}

export function getProviderSpec(id: string): ProviderSpec | undefined {
  return SPEC_BY_ID.get(id.trim().toLowerCase());
}

export function isKnownProviderId(id: string): boolean {
  return SPEC_BY_ID.has(id.trim().toLowerCase());
}

export function getProvidersByCategory(category: ProviderCategoryScope): ProviderSpec[] {
  return PROVIDER_MANIFEST.filter((spec) => spec.categories.includes(category));
}

/**
 * Returns one deduplicated entry per `UserProviderConfig` field, collapsing shared keys
 * such as `jina-reader` and `jina-search` onto one `jinaApiKey` entry.
 */
export function getUserConfigFields(): UserConfigFieldSpec[] {
  const seen = new Set<keyof UserProviderConfig>();
  const fields: UserConfigFieldSpec[] = [];

  for (const spec of PROVIDER_MANIFEST) {
    if (!spec.userConfigField || !spec.headerName) continue;
    if (seen.has(spec.userConfigField)) continue;
    seen.add(spec.userConfigField);
    fields.push({
      id: spec.capabilityKey ?? spec.id,
      label: spec.capabilityKey === 'jina' ? 'Jina' : spec.label,
      userConfigField: spec.userConfigField,
      headerName: spec.headerName,
      ...(spec.envKey ? { envKey: spec.envKey } : {}),
      rateMeta: spec.rateMeta,
    });
  }

  return fields;
}

/**
 * Returns `UserProviderConfig -> process.env key` mappings, excluding `openDeepWikiUrl`
 * and deduplicating shared credential fields.
 */
export function getEnvKeyMap(): Record<string, string> {
  const envMap: Record<string, string> = {};
  for (const spec of PROVIDER_MANIFEST) {
    if (!spec.userConfigField || !spec.envKey) continue;
    if (!(spec.userConfigField in envMap)) {
      envMap[spec.userConfigField] = spec.envKey;
    }
  }
  return envMap;
}

/**
 * Returns canonical `/api/capabilities` key -> `process.env` name mappings (e.g. `jina -> JINA_API_KEY`).
 */
export function getCapabilitiesEnvMap(): Record<string, string> {
  const map: Record<string, string> = {};
  for (const spec of PROVIDER_MANIFEST) {
    if (!spec.envKey) continue;
    const key = spec.capabilityKey ?? spec.id;
    if (!(key in map)) {
      map[key] = spec.envKey;
    }
  }
  return map;
}

/**
 * Returns engine-to-family mappings where `engineFamily` groups distinct engine IDs.
 */
export function getEngineFamilies(): Record<string, string> {
  const families: Record<string, string> = {};
  for (const spec of PROVIDER_MANIFEST) {
    if (spec.engineFamily !== spec.id) {
      families[spec.id] = spec.engineFamily;
    }
  }
  return families;
}

export function getDefaultEngineWeights(): Record<string, number> {
  const weights: Record<string, number> = {};
  for (const spec of PROVIDER_MANIFEST) {
    weights[spec.id] = spec.defaultWeight;
  }
  return weights;
}
