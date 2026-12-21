import { resolveRegionProfile } from './search-engine';
import type { SearchRegion } from './search-types';

export interface SuggestOptions {
  region?: SearchRegion;
  acceptLanguage?: string;
}

/**
 * Pure-Node query autocomplete via DuckDuckGo with regional Wikipedia OpenSearch fallback.
 */
export async function getSuggestions(
  rawQuery: string,
  options: SuggestOptions = {}
): Promise<string[]> {
  const q = rawQuery.trim();
  if (!q || q.length < 2) {
    return [];
  }

  const regionProfile = resolveRegionProfile(options.region || 'auto', q, options.acceptLanguage);

  try {
    const ddgUrl = `https://duckduckgo.com/ac/?q=${encodeURIComponent(q)}&kl=${encodeURIComponent(regionProfile.ddgKl)}&type=list`;
    const res = await fetch(ddgUrl, {
      cache: 'no-store',
      signal: AbortSignal.timeout(2000),
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': `${regionProfile.bingLang},${regionProfile.lang};q=0.9`,
      },
    });

    if (res.ok) {
      const data: unknown = await res.json();
      if (Array.isArray(data) && Array.isArray(data[1])) {
        return data[1].filter((item): item is string => typeof item === 'string').slice(0, 7);
      }
    }
  } catch {
    // fallback to regional wikipedia opensearch
    try {
      const wikiUrl = `https://${regionProfile.wikiLang}.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(q)}&limit=6&namespace=0&format=json`;
      const wikiRes = await fetch(wikiUrl, {
        cache: 'no-store',
        signal: AbortSignal.timeout(2000),
      });
      if (wikiRes.ok) {
        const wikiData: unknown = await wikiRes.json();
        if (Array.isArray(wikiData) && Array.isArray(wikiData[1])) {
          return wikiData[1].filter((item): item is string => typeof item === 'string').slice(0, 6);
        }
      }
    } catch {
      // return empty if network offline
    }
  }

  return [];
}
