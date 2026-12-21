// SPDX-License-Identifier: AGPL-3.0-or-later
// Thin compatibility barrel delegating to modular web adapters (`lib/providers/web/*`).
// Upstream attribution: ../third_party/searxng/NOTICE.md
import {
  buildDuckDuckGoPostRequest,
  duckduckgoAdapter,
  parseDuckDuckGoHtml,
} from './providers/web/duckduckgo';
import { marginaliaAdapter } from './providers/web/marginalia';
import type { SearchRegion, SearchResult, TimeRange } from './search-types';

export const WEB_ENGINES = {
  duckduckgo: 'DuckDuckGo',
  marginalia: 'Marginalia',
} as const;

export type WebEngine = keyof typeof WEB_ENGINES;

interface SearchOptions {
  query: string;
  page: number;
  region: SearchRegion;
  timeRange: TimeRange;
}

export class WebEngineError extends Error {
  constructor(
    message: string,
    public status: 'error' | 'timeout' | 'cooldown' = 'error'
  ) {
    super(message);
  }
}

export const duckduckgo = duckduckgoAdapter;
export const marginalia = marginaliaAdapter;

export function buildWebRequest(engine: WebEngine, options: SearchOptions, vqd?: string) {
  if (engine !== 'duckduckgo') return null;
  return buildDuckDuckGoPostRequest(
    options.query,
    options.region,
    options.timeRange,
    options.page,
    vqd
  );
}

export function parseWebResponse(
  engine: WebEngine,
  html: string,
  responseUrl: string,
  page: number
) {
  if (engine !== 'duckduckgo') {
    throw new WebEngineError(`HTML parser unsupported for ${engine}`);
  }
  const parsed = parseDuckDuckGoHtml(html, responseUrl, page);
  if (parsed.challenge) {
    throw new WebEngineError(`${WEB_ENGINES[engine]} CAPTCHA`, 'cooldown');
  }
  return { results: parsed.results, vqd: parsed.vqd };
}

export async function searchWebEngine(
  engine: WebEngine,
  options: SearchOptions
): Promise<SearchResult[]> {
  const adapter = engine === 'marginalia' ? marginaliaAdapter : duckduckgoAdapter;
  const outcome = await adapter.run(options.query, {
    tier: 'keyless',
    category: 'all',
    timeRange: options.timeRange,
    region: options.region,
    page: options.page,
  });

  if (outcome.status === 'cooldown') {
    throw new WebEngineError(outcome.error || `${WEB_ENGINES[engine]} cooldown`, 'cooldown');
  }
  if (outcome.status === 'error') {
    const isTimeout = Boolean(outcome.error && /timed? ?out|abort/i.test(outcome.error));
    throw new WebEngineError(
      outcome.error || `${WEB_ENGINES[engine]} error`,
      isTimeout ? 'timeout' : 'error'
    );
  }
  return outcome.data;
}
