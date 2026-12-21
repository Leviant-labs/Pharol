import { getEngineFamilies, getProviderSpec } from '../providers/manifest';
import type { SearchCategory, SearchResult, TimeRange } from '../search-types';
import type { FusionMethod } from './profile-schema';

export interface FusionConfig {
  method: FusionMethod;
  rrfK: number;
  engineWeights: Record<string, number>;
  engineFamilies: Record<string, string>;
}

export interface RankOptions {
  category?: SearchCategory;
  regionCode?: string;
  timeRange?: TimeRange;
  nowMs?: number;
}

export const DIRECT_WIRE_DEFAULT_WEIGHTS: Readonly<Record<string, number>> = {
  rtp: 1.24,
  publico: 1.22,
  observador: 1.2,
  eco: 1.2,
  bbc: 1.18,
  npr: 1.16,
  guardian: 1.16,
  noticiasaominuto: 1.16,
  arstechnica: 1.1,
};

export const CATEGORY_ENGINE_WEIGHTS: Partial<Record<SearchCategory, Record<string, number>>> = {
  science: {
    openalex: 1.32,
    semanticscholar: 1.3,
    europepmc: 1.24,
    pubmed: 1.22,
    openaire: 1.2,
    arxiv: 1.18,
    inspire: 1.15,
    core: 1.15,
    crossref: 1.1,
    hal: 1.08,
    datacite: 1.06,
    wikipedia: 0.35,
  },
  code: {
    context7: 1.28,
    gitmcp: 1.26,
    mdn: 1.24,
    deepwiki: 1.24,
    parallel: 1.24,
    exa: 1.22,
    github: 1.2,
    stackoverflow: 1.18,
    'grep-app': 1.16,
    npm: 1.1,
    crates: 1.1,
    pypi: 1.1,
    hackernews: 1.0,
  },
};

const TRACKING_PARAMS = new Set([
  'share',
  'st_source',
  'oc',
  'action',
  'si',
  'mc_cid',
  'mc_eid',
  'igshid',
  'ref_src',
  'ref_url',
  'fbclid',
  'gclid',
  'msclkid',
  'ref',
  'source',
  'spm',
  'ocid',
  'ncid',
]);

export function normalizeUrl(urlStr: string): string {
  try {
    const parsed = new URL(urlStr);
    parsed.hash = '';
    parsed.hostname = parsed.hostname.replace(/^www\./, '').toLowerCase();

    for (const key of Array.from(parsed.searchParams.keys())) {
      const lowerKey = key.toLowerCase();
      if (lowerKey.startsWith('utm_') || TRACKING_PARAMS.has(lowerKey)) {
        parsed.searchParams.delete(key);
      }
    }

    // Canonicalize Wikipedia article URLs so `%20`/space titles dedupe with `_` titles,
    // and a bare `wikipedia.org` host resolves to the default `en.wikipedia.org`.
    if (parsed.hostname === 'wikipedia.org' || parsed.hostname.endsWith('.wikipedia.org')) {
      if (parsed.hostname === 'wikipedia.org') {
        parsed.hostname = 'en.wikipedia.org';
      }
      if (parsed.pathname.startsWith('/wiki/')) {
        try {
          parsed.pathname = decodeURIComponent(parsed.pathname).replace(/ /g, '_');
        } catch {
          parsed.pathname = parsed.pathname.replace(/%20/gi, '_').replace(/ /g, '_');
        }
      }
    }

    let normalized = parsed.toString();
    if (normalized.endsWith('/')) {
      normalized = normalized.slice(0, -1);
    }
    return normalized;
  } catch {
    return urlStr.trim().replace(/\/$/, '');
  }
}

export function extractDomain(urlStr: string): string {
  try {
    return new URL(urlStr).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return urlStr;
  }
}

/**
 * Resolves the logical publisher domain, preferring `<source url>` metadata when an
 * article has not yet been decoded from `news.google.com`.
 */
export function resolveLogicalDomain(
  item: Pick<SearchResult, 'url' | 'publisherUrl' | 'sourceDomain'>
): string {
  if (typeof item.sourceDomain === 'string' && item.sourceDomain.trim()) {
    return item.sourceDomain.trim().replace(/^www\./, '').toLowerCase();
  }
  return extractDomain(item.publisherUrl || item.url);
}

export function getDisplayUrl(urlStr: string): string {
  try {
    const parsed = new URL(urlStr);
    const domain = parsed.hostname.replace(/^www\./, '');
    const pathname = parsed.pathname;
    if (pathname && pathname !== '/') {
      const parts = pathname.split('/').filter(Boolean).slice(0, 2);
      return parts.length > 0 ? `${domain} › ${parts.join(' › ')}` : domain;
    }
    return domain;
  } catch {
    return urlStr;
  }
}

export function parseApproximateTimestamp(
  publishedDate?: string,
  nowMs: number = Date.now()
): number | null {
  if (!publishedDate) return null;
  const trimmed = publishedDate.trim();
  if (!trimmed) return null;

  if (/^(?:today|hoje|just now|agora)$/i.test(trimmed)) {
    return nowMs;
  }
  if (/^(?:yesterday|ontem)$/i.test(trimmed)) {
    return nowMs - 86_400_000;
  }
  if (/^\d{4}$/.test(trimmed)) {
    return new Date(`${trimmed}-06-15T00:00:00Z`).getTime();
  }

  const relEn = trimmed.match(/^(\d+)\s+(minute|hour|day|week|month|year)s?\s+ago$/i);
  if (relEn) {
    const val = Number(relEn[1]);
    const unit = relEn[2].toLowerCase();
    const mult =
      unit === 'minute'
        ? 60_000
        : unit === 'hour'
        ? 3_600_000
        : unit === 'day'
        ? 86_400_000
        : unit === 'week'
        ? 7 * 86_400_000
        : unit === 'month'
        ? 30 * 86_400_000
        : 365 * 86_400_000;
    return nowMs - val * mult;
  }

  const relPt = trimmed.match(/^há\s+(\d+)\s+(minuto|hora|dia|semana|mês|mes|ano)s?$/i);
  if (relPt) {
    const val = Number(relPt[1]);
    const unit = relPt[2].toLowerCase();
    const mult =
      unit === 'minuto'
        ? 60_000
        : unit === 'hora'
        ? 3_600_000
        : unit === 'dia'
        ? 86_400_000
        : unit === 'semana'
        ? 7 * 86_400_000
        : unit.startsWith('m')
        ? 30 * 86_400_000
        : 365 * 86_400_000;
    return nowMs - val * mult;
  }

  const parsed = Date.parse(trimmed);
  return Number.isNaN(parsed) ? null : parsed;
}

export interface PreparedLexicalQuery {
  trimmedLower: string;
  terms: string[];
}

export function prepareLexicalQuery(query?: string): PreparedLexicalQuery | null {
  if (!query) return null;
  const trimmedLower = query.toLowerCase().trim();
  const terms = trimmedLower
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1);
  if (terms.length === 0) return null;
  return { trimmedLower, terms };
}

export function computeLexicalBoost(
  title: string,
  snippet: string,
  prepared: PreparedLexicalQuery | null
): number {
  if (!prepared) return 0;
  const { terms, trimmedLower } = prepared;
  const lowerTitle = title.toLowerCase();
  const lowerSnippet = snippet.toLowerCase();
  let matchedTitle = 0;
  let matchedSnippet = 0;

  for (const term of terms) {
    if (lowerTitle.includes(term)) matchedTitle++;
    if (lowerSnippet.includes(term)) matchedSnippet++;
  }

  const titleRatio = matchedTitle / terms.length;
  const snippetRatio = matchedSnippet / terms.length;
  const exactBonus = lowerTitle.includes(trimmedLower) ? 1.2 : 0;

  return titleRatio * 1.6 + snippetRatio * 0.6 + exactBonus;
}

export function isFreshnessSensitiveQuery(query?: string): boolean {
  if (!query) return false;
  return /\b(202[4-9]|today|hoje|latest|recent|breaking|news|not[íi]cias|atual|elei[çc][õo]es|election|prime minister|primeiro[- ]ministro|president|presidente|price|pre[çc]o|release|update|score|montenegro)\b/i.test(
    query
  );
}

export function computeRegionalDomainBoost(urlOrDomain: string, regionCode?: string): number {
  if (!regionCode || regionCode === 'global' || regionCode === 'auto' || regionCode === 'en-US') {
    return 0;
  }
  const domain = urlOrDomain.includes('://')
    ? extractDomain(urlOrDomain)
    : urlOrDomain.trim().replace(/^www\./, '').toLowerCase();
  if (!domain) return 0;

  if (regionCode === 'pt-PT') {
    if (
      domain.endsWith('.pt') ||
      domain === 'pt.wikipedia.org' ||
      domain === 'noticiasaominuto.com' ||
      domain === 'jornaleconomico.sapo.pt' ||
      domain === 'eco.sapo.pt'
    ) {
      return 1.4;
    }
    return 0;
  }

  if (regionCode === 'pt-BR') {
    return domain.endsWith('.br') || domain === 'pt.wikipedia.org' ? 1.4 : 0;
  }
  if (regionCode === 'es-ES') {
    return domain.endsWith('.es') || domain === 'es.wikipedia.org' ? 1.3 : 0;
  }
  if (regionCode === 'fr-FR') {
    return domain.endsWith('.fr') || domain === 'fr.wikipedia.org' ? 1.3 : 0;
  }
  if (regionCode === 'de-DE') {
    return domain.endsWith('.de') || domain === 'de.wikipedia.org' ? 1.3 : 0;
  }
  if (regionCode === 'en-GB') {
    return domain.endsWith('.uk') || domain === 'bbc.co.uk' || domain === 'theguardian.com' ? 1.1 : 0;
  }
  return 0;
}

export function computeRecencyBoost(
  publishedDate: string | undefined,
  category: string,
  freshnessSensitive: boolean,
  nowMs: number = Date.now()
): number {
  const ts = parseApproximateTimestamp(publishedDate, nowMs);
  if (ts === null) return 0;

  const ageHours = Math.max(0, (nowMs - ts) / 3_600_000);
  const weight = category === 'news' || freshnessSensitive ? 1.0 : 0.4;

  if (ageHours <= 48) return 2.6 * weight;
  if (ageHours <= 24 * 7) return 1.8 * weight;
  if (ageHours <= 24 * 30) return 0.9 * weight;
  if (ageHours <= 24 * 180) return 0.25 * weight;
  if (ageHours > 24 * 365 * 2 && (category === 'news' || freshnessSensitive)) {
    return -0.7;
  }
  return 0;
}

const DEFAULT_FAMILIES = getEngineFamilies();

export function resolveEngineFamily(
  engine: string,
  fusionConfig?: Partial<FusionConfig>
): string {
  const key = engine.trim().toLowerCase();
  return fusionConfig?.engineFamilies?.[key] ?? DEFAULT_FAMILIES[key] ?? key;
}

export function getEffectiveEngineWeight(
  engine: string,
  category?: SearchCategory,
  fusionConfig?: Partial<FusionConfig>
): number {
  const key = engine.trim().toLowerCase();
  const baseWeight =
    DIRECT_WIRE_DEFAULT_WEIGHTS[key] ?? getProviderSpec(key)?.defaultWeight ?? 1.0;
  const userWeight = fusionConfig?.engineWeights?.[key];

  // Explicit user override (different from manifest default) takes top priority
  if (typeof userWeight === 'number' && Math.abs(userWeight - baseWeight) > 1e-6) {
    return userWeight;
  }

  const catWeight = category ? CATEGORY_ENGINE_WEIGHTS[category]?.[key] : undefined;
  if (catWeight !== undefined) {
    return catWeight;
  }

  return typeof userWeight === 'number' ? userWeight : baseWeight;
}

function computeBaseContribution(
  method: FusionMethod,
  weight: number,
  pos: number,
  rrfK: number
): number {
  if (method === 'weighted') {
    return weight * (1 - Math.min(pos, 20) / 20) * 3.0;
  }
  return weight * ((rrfK + 1) / (rrfK + pos + 1)) * 2.5;
}

/**
 * Calibrated 4-mode result fusion (`rrf`, `consensus`, `weighted`, `recency`) combined
 * with lexical relevance, recency decay, regional domain affinity (honoring `<source url>`
 * `sourceDomain` / `publisherUrl`), academic citation / open-PDF authority, repo star
 * authority, and hostname diversity dampening.
 */
export function fuseAndRankResults(
  results: SearchResult[],
  query?: string,
  options: RankOptions = {},
  fusionConfig?: Partial<FusionConfig>
): SearchResult[] {
  interface RankedEntry {
    result: SearchResult;
    baseScore: number;
    additiveBoost: number;
    engineCount: number;
    engines: string[];
    engineFamilies: Map<string, number>;
    logicalDomain: string;
    recencyModeBonus: number;
  }

  const method: FusionMethod = fusionConfig?.method ?? 'rrf';
  const rrfK = Math.max(1, fusionConfig?.rrfK ?? 60);
  const nowMs = options.nowMs ?? Date.now();
  const preparedQuery = prepareLexicalQuery(query);
  const freshnessSensitive =
    isFreshnessSensitiveQuery(query) || Boolean(options.timeRange && options.timeRange !== 'all');
  const map = new Map<string, RankedEntry>();
  const engineAutoPos = new Map<string, number>();

  for (const item of results) {
    const norm = normalizeUrl(item.publisherUrl || item.url);
    if (!norm) continue;

    const eng = item.engine.toLowerCase();
    const family = resolveEngineFamily(eng, fusionConfig);
    const pos =
      typeof item.rankPosition === 'number' ? item.rankPosition : engineAutoPos.get(eng) ?? 0;
    engineAutoPos.set(eng, (engineAutoPos.get(eng) ?? 0) + 1);

    const effectiveCategory = options.category || item.category;
    const weight = getEffectiveEngineWeight(eng, effectiveCategory, fusionConfig);
    const contrib = computeBaseContribution(method, weight, pos, rrfK);
    const logicalDomain = resolveLogicalDomain(item);

    const existing = map.get(norm);
    if (existing) {
      const prevFamilyContrib = existing.engineFamilies.get(family);

      if (prevFamilyContrib === undefined) {
        existing.engineFamilies.set(family, contrib);
        if (method === 'weighted') {
          if (contrib > existing.baseScore) {
            existing.baseScore = contrib;
          }
        } else if (method === 'consensus') {
          existing.baseScore += contrib + 1.5;
        } else {
          // rrf and recency sum highest contributions per independent engine family
          existing.baseScore += contrib;
        }
      } else if (contrib > prevFamilyContrib) {
        if (method === 'weighted') {
          if (contrib > existing.baseScore) {
            existing.baseScore = contrib;
          }
        } else {
          existing.baseScore += contrib - prevFamilyContrib;
        }
        existing.engineFamilies.set(family, contrib);
      }

      if (!existing.engines.includes(item.engine)) {
        existing.engines.push(item.engine);
        existing.engineCount += 1;
        existing.result.engine = existing.engines.join(', ');
      }

      if (!existing.result.publisherUrl && item.publisherUrl) {
        existing.result.publisherUrl = item.publisherUrl;
      }
      if (!existing.result.sourceDomain && item.sourceDomain) {
        existing.result.sourceDomain = item.sourceDomain;
      }
      if (item.snippet.length > existing.result.snippet.length && !item.snippet.startsWith('http')) {
        existing.result.snippet = item.snippet;
      }
      if (!existing.result.publishedDate && item.publishedDate) {
        existing.result.publishedDate = item.publishedDate;
      }
      if (!existing.result.thumbnail && item.thumbnail) {
        existing.result.thumbnail = item.thumbnail;
      }
      if (!existing.result.pdfUrl && item.pdfUrl) {
        existing.result.pdfUrl = item.pdfUrl;
      }
      if (!existing.result.doi && item.doi) {
        existing.result.doi = item.doi;
      }
      if (!existing.result.tldr && item.tldr) {
        existing.result.tldr = item.tldr;
      }
      if (
        item.citations !== undefined &&
        (existing.result.citations === undefined || item.citations > existing.result.citations)
      ) {
        existing.result.citations = item.citations;
      }
      if (!existing.result.codeSection && item.codeSection) {
        existing.result.codeSection = item.codeSection;
      }
      if (!existing.result.scienceSection && item.scienceSection) {
        existing.result.scienceSection = item.scienceSection;
      }
      if (!existing.result.wikiUrls && item.wikiUrls) {
        existing.result.wikiUrls = item.wikiUrls;
      }
      if (!existing.result.mcpUrl && item.mcpUrl) {
        existing.result.mcpUrl = item.mcpUrl;
      }
      if (!existing.result.installCommand && item.installCommand) {
        existing.result.installCommand = item.installCommand;
        existing.result.packageName = item.packageName;
        existing.result.version = item.version;
      }
    } else {
      const lexicalBoost = computeLexicalBoost(item.title, item.snippet, preparedQuery);
      const explicitBonus = item.score ? Math.min(item.score, 5) * 0.15 : 0;
      const recencyBoost = computeRecencyBoost(
        item.publishedDate,
        item.category,
        freshnessSensitive,
        nowMs
      );
      const regionBoost = computeRegionalDomainBoost(logicalDomain, options.regionCode);
      const citationBoost =
        effectiveCategory === 'science' && typeof item.citations === 'number' && item.citations > 0
          ? Math.min(1.6, Math.log10(item.citations + 1) * 0.35)
          : 0;
      const openPdfBoost = effectiveCategory === 'science' && item.pdfUrl ? 0.35 : 0;
      const starBoost =
        effectiveCategory === 'code' && typeof item.stars === 'number' && item.stars > 0
          ? Math.min(1.2, Math.log10(item.stars + 1) * 0.22)
          : 0;

      let recencyModeBonus = 0;
      if (method === 'recency') {
        const ts = parseApproximateTimestamp(item.publishedDate, nowMs);
        if (ts !== null) {
          const ageHours = Math.max(0, (nowMs - ts) / 3_600_000);
          recencyModeBonus = 2.5 * Math.exp(-ageHours / 36);
        }
      }

      map.set(norm, {
        result: {
          ...item,
          displayedUrl: item.displayedUrl || getDisplayUrl(item.publisherUrl || item.url),
        },
        baseScore: contrib,
        additiveBoost:
          lexicalBoost +
          explicitBonus +
          recencyBoost +
          regionBoost +
          citationBoost +
          openPdfBoost +
          starBoost,
        engineCount: 1,
        engines: [item.engine],
        engineFamilies: new Map([[family, contrib]]),
        logicalDomain,
        recencyModeBonus,
      });
    }
  }

  const scored = Array.from(map.values()).map((entry) => ({
    ...entry,
    totalScore: entry.baseScore + entry.recencyModeBonus + entry.additiveBoost,
  }));

  scored.sort((a, b) => b.totalScore - a.totalScore);

  const domainCounts = new Map<string, number>();
  for (const entry of scored) {
    const domain = entry.logicalDomain;
    const seen = domainCounts.get(domain) || 0;
    domainCounts.set(domain, seen + 1);
    if (seen >= 2) {
      entry.totalScore *= Math.pow(0.82, seen - 1);
    }
    entry.result.score = Number(entry.totalScore.toFixed(3));
  }

  return scored
    .sort((a, b) => (b.result.score || 0) - (a.result.score || 0))
    .map((entry) => entry.result);
}
