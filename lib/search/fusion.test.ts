import test from 'node:test';
import assert from 'node:assert/strict';
import type { SearchResult } from '../search-types';
import { fuseAndRankResults, normalizeUrl } from './fusion';
import { DEFAULT_SEARCH_PROFILE } from './profile-schema';

function makeResult(partial: Partial<SearchResult> & { id: string; url: string; engine: string }): SearchResult {
  return {
    title: partial.title ?? 'Article title',
    displayedUrl: partial.displayedUrl ?? 'example.com',
    snippet: partial.snippet ?? 'Detailed summary text.',
    category: partial.category ?? 'news',
    ...partial,
  };
}

test('calibrated RRF matches additive scale, preserves bing-news-index dedup, and switches cleanly across all 4 modes', () => {
  const sharedResults: SearchResult[] = [
    makeResult({
      id: 'ddg-news-1',
      url: 'https://example.org/shared',
      engine: 'duckduckgo-news',
      rankPosition: 0,
      publishedDate: '2026-12-01T10:00:00Z',
    }),
    makeResult({
      id: 'bing-news-1',
      url: 'https://example.org/shared',
      engine: 'bing-news',
      rankPosition: 0,
      publishedDate: '2026-12-01T10:00:00Z',
    }),
    makeResult({
      id: 'wiki-1',
      url: 'https://en.wikipedia.org/wiki/Consensus_doc',
      engine: 'wikipedia',
      category: 'all',
      rankPosition: 1,
    }),
    makeResult({
      id: 'ddg-web-1',
      url: 'https://en.wikipedia.org/wiki/Consensus_doc',
      engine: 'duckduckgo',
      category: 'all',
      rankPosition: 1,
    }),
  ];

  const fixedNowMs = Date.UTC(2026, 11, 3, 12, 0, 0);
  const rrfRanked = fuseAndRankResults(
    sharedResults,
    undefined,
    { category: 'news', nowMs: fixedNowMs },
    DEFAULT_SEARCH_PROFILE.fusion
  );
  const sharedHit = rrfRanked.find((r) => r.id === 'ddg-news-1');
  assert.ok(sharedHit?.score);
  // Single bing-news-index contribution (~2.80) + 50h recency boost (1.8) = ~4.60, not dual-summed (~7.35)
  assert.ok(sharedHit.score > 4.4 && sharedHit.score < 4.8);

  const consensusRanked = fuseAndRankResults(
    sharedResults,
    undefined,
    { category: 'all', nowMs: fixedNowMs },
    { ...DEFAULT_SEARCH_PROFILE.fusion, method: 'consensus' }
  );
  const wikiConsensus = consensusRanked.find((r) => r.url.includes('Consensus_doc'));
  assert.ok(wikiConsensus?.score);
  assert.ok(wikiConsensus.score > 6.5); // includes +1.5 independent family consensus bonus

  const weightedRanked = fuseAndRankResults(
    [
      makeResult({ id: 'w-a', url: 'https://a.example.org/x', engine: 'tavily', category: 'all', rankPosition: 0 }),
      makeResult({ id: 'w-a2', url: 'https://a.example.org/x', engine: 'wikipedia', category: 'all', rankPosition: 0 }),
      makeResult({ id: 'w-b', url: 'https://b.example.org/y', engine: 'duckduckgo', category: 'all', rankPosition: 0 }),
    ],
    undefined,
    { category: 'all' },
    { ...DEFAULT_SEARCH_PROFILE.fusion, method: 'weighted' }
  );
  // weighted mode uses max single source (duckduckgo 1.25 > tavily 1.2) with no multi-engine sum
  assert.equal(weightedRanked[0].id, 'w-b');

  const nowMs = Date.UTC(2026, 11, 3, 12, 0, 0);
  const recencyRanked = fuseAndRankResults(
    [
      makeResult({
        id: 'old',
        url: 'https://old.example.org/1',
        engine: 'duckduckgo',
        category: 'news',
        rankPosition: 0,
        publishedDate: new Date(nowMs - 5 * 24 * 3600_000).toISOString(),
      }),
      makeResult({
        id: 'fresh',
        url: 'https://fresh.example.org/2',
        engine: 'marginalia',
        category: 'news',
        rankPosition: 5,
        publishedDate: new Date(nowMs - 30 * 60_000).toISOString(),
      }),
    ],
    undefined,
    { category: 'news', nowMs },
    { ...DEFAULT_SEARCH_PROFILE.fusion, method: 'recency' }
  );
  assert.equal(recencyRanked[0].id, 'fresh');
});

test('preserves CATEGORY_ENGINE_WEIGHTS beneath user overrides and resolves logical domain from sourceDomain', () => {
  const sciRanked = fuseAndRankResults(
    [
      makeResult({
        id: 'wiki',
        url: 'https://en.wikipedia.org/wiki/CRISPR',
        engine: 'wikipedia',
        category: 'science',
        rankPosition: 0,
      }),
      makeResult({
        id: 'oa',
        url: 'https://openalex.org/W1',
        engine: 'openalex',
        category: 'science',
        rankPosition: 1,
      }),
    ],
    undefined,
    { category: 'science' },
    DEFAULT_SEARCH_PROFILE.fusion
  );
  // science.wikipedia = 0.35 vs science.openalex = 1.32
  assert.equal(sciRanked[0].id, 'oa');

  // Undecoded Google News URLs with distinct <source url> sourceDomains get regional boost without collapsing onto news.google.com
  const gnewsRegional = fuseAndRankResults(
    [
      makeResult({
        id: 'gn-pt',
        url: 'https://news.google.com/rss/articles/CBMiTest1',
        publisherUrl: 'https://www.publico.pt/story-1',
        sourceDomain: 'publico.pt',
        engine: 'google-news',
        rankPosition: 2,
      }),
      makeResult({
        id: 'gn-en',
        url: 'https://news.google.com/rss/articles/CBMiTest2',
        publisherUrl: 'https://example.com/story-2',
        sourceDomain: 'example.com',
        engine: 'google-news',
        rankPosition: 0,
      }),
    ],
    undefined,
    { category: 'news', regionCode: 'pt-PT' },
    DEFAULT_SEARCH_PROFILE.fusion
  );
  assert.equal(gnewsRegional[0].id, 'gn-pt');
});

test('normalizeUrl strips share/st_source/oc/utm tracking params (case-insensitive) and canonicalizes Wikipedia URLs', () => {
  // Tracking-param stripping: share, st_source, oc, utm_abc (plus case variants) removed; real params kept
  assert.equal(
    normalizeUrl('https://example.com/story?share=facebook&st_source=ai_overview&oc=5&utm_abc=xyz&id=42'),
    'https://example.com/story?id=42'
  );
  assert.equal(
    normalizeUrl('https://example.com/story?UTM_SOURCE=news&Si=abc&mc_cid=1&page=2'),
    'https://example.com/story?page=2'
  );
  assert.equal(
    normalizeUrl('https://example.com/story?utm_source=x&utm_medium=y&utm_campaign=z&fbclid=abc'),
    'https://example.com/story'
  );

  // Wikipedia canonicalization: bare host -> en.wikipedia.org, %20/spaces -> `_`
  const bare = normalizeUrl('https://wikipedia.org/wiki/Abdul%20El-Sayed');
  const tracked = normalizeUrl('https://en.wikipedia.org/wiki/Abdul_El-Sayed?st_source=ai_overview');
  assert.equal(bare, tracked);
  assert.equal(bare, 'https://en.wikipedia.org/wiki/Abdul_El-Sayed');
  assert.equal(
    normalizeUrl('https://pt.wikipedia.org/wiki/Lu%C3%ADs%20Montenegro'),
    'https://pt.wikipedia.org/wiki/Lu%C3%ADs_Montenegro'
  );

  // Fusion dedup: the two Wikipedia variants collapse into a single ranked result
  const fused = fuseAndRankResults(
    [
      makeResult({
        id: 'wiki-a',
        url: 'https://wikipedia.org/wiki/Abdul%20El-Sayed',
        engine: 'duckduckgo',
        category: 'all',
        rankPosition: 0,
      }),
      makeResult({
        id: 'wiki-b',
        url: 'https://en.wikipedia.org/wiki/Abdul_El-Sayed?st_source=ai_overview&share=copy',
        engine: 'wikipedia',
        category: 'all',
        rankPosition: 0,
      }),
      makeResult({
        id: 'other',
        url: 'https://example.com/other?utm_abc=1',
        engine: 'duckduckgo',
        category: 'all',
        rankPosition: 1,
      }),
    ],
    'Abdul El-Sayed',
    { category: 'all' },
    DEFAULT_SEARCH_PROFILE.fusion
  );
  assert.equal(fused.length, 2);
  assert.equal(fused.filter((r) => r.url.includes('Abdul')).length, 1);
});
