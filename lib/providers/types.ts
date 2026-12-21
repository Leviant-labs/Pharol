import type {
  ParsedQuery,
  ReaderContent,
  SearchCategory,
  SearchRegion,
  SearchResult,
  TimeRange,
} from '../search-types';

export type OutcomeStatus =
  | 'ok'
  | 'empty'
  | 'cooldown'
  | 'auth_required'
  | 'unsupported'
  | 'error';

export interface ProviderOutcome<T = SearchResult[]> {
  status: OutcomeStatus;
  data: T;
  tier: 'keyless' | 'keyed';
  retryAfterMs?: number;
  error?: string;
}

export interface AdapterExecutionContext {
  tier: 'keyless' | 'keyed';
  apiKey?: string;
  category: SearchCategory;
  timeRange: TimeRange;
  region: SearchRegion;
  page: number;
  signal?: AbortSignal;
  pacerWaitMs?: number;
  site?: string;
  parsedQuery?: ParsedQuery;
  maxResults?: number;
  timeoutMs?: number;
  exaCategory?: 'github' | 'publication' | 'pdf' | 'news';
  startPublishedDate?: string;
  domainType?: 'news' | 'web';
  jinaMode?: 'reader' | 'search' | 'ssrn' | 'images' | 'pdf' | 'arxiv';
}

/**
 * Pure-TS search provider contract.
 * Invariants:
 * - Zero Next.js, React, or `node:*` filesystem imports.
 * - Never read `process.env` directly; all credentials enter via `ctx.apiKey`.
 * - Use relative imports only (`packages/cli/tsconfig.build.json` has no `@/*` alias).
 * - Avoid lookaround regexes in new `lib/providers/*` modules.
 */
export interface ProviderAdapter {
  readonly id: string;
  run(query: string, ctx: AdapterExecutionContext): Promise<ProviderOutcome>;
}

/**
 * Pure-TS webpage extraction adapter contract.
 * Same pure-boundary, relative-import, and zero-`process.env` invariants as `ProviderAdapter`.
 */
export interface ReaderAdapter {
  readonly id: string;
  extract(url: string, ctx: AdapterExecutionContext): Promise<ProviderOutcome<ReaderContent | null>>;
}
