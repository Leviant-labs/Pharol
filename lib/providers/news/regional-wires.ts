import { browserFetch, buildBrowserHeaders } from '../../browser-transport';
import { cleanMarkdownSnippet, decodeHtmlEntities } from '../../search-engine';
import { getDisplayUrl } from '../../search/fusion';
import type { SearchRegion, SearchResult } from '../../search-types';
import { REGIONAL_OPEN_WIRE_DOMAINS } from './wire-domains';

export { REGIONAL_OPEN_WIRE_DOMAINS };

export interface WireFeedSpec {
  url: string;
  engine: string;
  label: string;
  topics?: Array<'TOP' | 'TECHNOLOGY' | 'SCIENCE' | 'BUSINESS' | 'WORLD'>;
}

/**
 * Region-specific open-access & national journalism feeds (`pt-PT` feeds preserved verbatim
 * from the existing civic journalism rules in `lib/news-service.ts`).
 */
export const REGIONAL_WIRE_PACKS: Record<
  Exclude<SearchRegion, 'auto' | 'global'>,
  readonly WireFeedSpec[]
> = {
  'pt-PT': [
    {
      url: 'https://www.rtp.pt/noticias/rss/pais',
      engine: 'rtp',
      label: 'RTP Notícias',
      topics: ['TOP', 'WORLD'],
    },
    {
      url: 'https://www.rtp.pt/noticias/rss/politica',
      engine: 'rtp',
      label: 'RTP Política',
      topics: ['TOP', 'WORLD'],
    },
    {
      url: 'https://www.rtp.pt/noticias/rss/economia',
      engine: 'rtp',
      label: 'RTP Economia',
      topics: ['TOP', 'BUSINESS'],
    },
    {
      url: 'https://www.rtp.pt/noticias/rss/mundo',
      engine: 'rtp',
      label: 'RTP Mundo',
      topics: ['TOP', 'WORLD'],
    },
    {
      url: 'https://www.noticiasaominuto.com/rss/pais',
      engine: 'noticiasaominuto',
      label: 'Notícias ao Minuto',
      topics: ['TOP'],
    },
    {
      url: 'https://www.noticiasaominuto.com/rss/economia',
      engine: 'noticiasaominuto',
      label: 'Notícias ao Minuto Economia',
      topics: ['TOP', 'BUSINESS'],
    },
    {
      url: 'https://www.noticiasaominuto.com/rss/tech',
      engine: 'noticiasaominuto',
      label: 'Notícias ao Minuto Tech',
      topics: ['TECHNOLOGY'],
    },
    {
      url: 'https://observador.pt/feed/',
      engine: 'observador',
      label: 'Observador',
      topics: ['TOP', 'WORLD'],
    },
    {
      url: 'https://eco.sapo.pt/feed/',
      engine: 'eco',
      label: 'ECO',
      topics: ['TOP', 'BUSINESS'],
    },
    {
      url: 'https://feeds.feedburner.com/PublicoRSS',
      engine: 'publico',
      label: 'Público',
      topics: ['TOP', 'WORLD'],
    },
  ],
  'en-US': [
    {
      url: 'https://feeds.npr.org/1001/rss.xml',
      engine: 'npr',
      label: 'NPR News',
      topics: ['TOP', 'WORLD'],
    },
    {
      url: 'https://www.pbs.org/newshour/feeds/rss/headlines',
      engine: 'pbs',
      label: 'PBS NewsHour',
      topics: ['TOP', 'WORLD'],
    },
    {
      url: 'https://rss.nytimes.com/services/xml/rss/nyt/HomePage.xml',
      engine: 'nytimes',
      label: 'New York Times',
      topics: ['TOP', 'WORLD'],
    },
    {
      url: 'https://feeds.npr.org/1019/rss.xml',
      engine: 'npr',
      label: 'NPR Tech',
      topics: ['TECHNOLOGY'],
    },
    {
      url: 'https://feeds.npr.org/1006/rss.xml',
      engine: 'npr',
      label: 'NPR Business',
      topics: ['BUSINESS'],
    },
    {
      url: 'https://feeds.npr.org/1007/rss.xml',
      engine: 'npr',
      label: 'NPR Science',
      topics: ['SCIENCE'],
    },
  ],
  'en-GB': [
    {
      url: 'https://feeds.bbci.co.uk/news/uk/rss.xml',
      engine: 'bbc',
      label: 'BBC UK',
      topics: ['TOP', 'WORLD'],
    },
    {
      url: 'https://www.theguardian.com/uk-news/rss',
      engine: 'guardian',
      label: 'The Guardian UK',
      topics: ['TOP', 'WORLD'],
    },
    {
      url: 'https://feeds.skynews.com/feeds/rss/uk.xml',
      engine: 'skynews',
      label: 'Sky News',
      topics: ['TOP'],
    },
  ],
  'pt-BR': [
    {
      url: 'https://agenciabrasil.ebc.com.br/rss/ultimasnoticias/feed.xml',
      engine: 'agenciabrasil',
      label: 'Agência Brasil',
      topics: ['TOP', 'WORLD'],
    },
    {
      url: 'https://g1.globo.com/rss/g1/',
      engine: 'g1',
      label: 'G1',
      topics: ['TOP'],
    },
    {
      url: 'https://rss.uol.com.br/feed/noticias.xml',
      engine: 'uol',
      label: 'UOL Notícias',
      topics: ['TOP'],
    },
  ],
  'es-ES': [
    {
      url: 'https://api2.rtve.es/rss/temas_noticias.xml',
      engine: 'rtve',
      label: 'RTVE',
      topics: ['TOP', 'WORLD'],
    },
    {
      url: 'https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/portada',
      engine: 'elpais',
      label: 'El País',
      topics: ['TOP', 'WORLD'],
    },
    {
      url: 'https://www.eldiario.es/rss/',
      engine: 'eldiario',
      label: 'elDiario.es',
      topics: ['TOP'],
    },
  ],
  'fr-FR': [
    {
      url: 'https://www.france24.com/fr/rss',
      engine: 'france24',
      label: 'France 24',
      topics: ['TOP', 'WORLD'],
    },
    {
      url: 'https://www.lemonde.fr/rss/une.xml',
      engine: 'lemonde',
      label: 'Le Monde',
      topics: ['TOP', 'WORLD'],
    },
    {
      url: 'https://www.rfi.fr/fr/rss',
      engine: 'rfi',
      label: 'RFI',
      topics: ['TOP', 'WORLD'],
    },
  ],
  'de-DE': [
    {
      url: 'https://www.tagesschau.de/infoservices/alle-meldungen-100~rss2.xml',
      engine: 'tagesschau',
      label: 'Tagesschau',
      topics: ['TOP', 'WORLD'],
    },
    {
      url: 'https://rss.dw.com/xml/rss-de-all',
      engine: 'dw',
      label: 'Deutsche Welle',
      topics: ['TOP', 'WORLD'],
    },
    {
      url: 'https://www.spiegel.de/schlagzeilen/tops/index.rss',
      engine: 'spiegel',
      label: 'Der Spiegel',
      topics: ['TOP'],
    },
  ],
};

export const GLOBAL_WIRE_PACKS: readonly WireFeedSpec[] = [
  { url: 'https://feeds.bbci.co.uk/news/world/rss.xml', engine: 'bbc', label: 'BBC World', topics: ['TOP', 'WORLD'] },
  { url: 'https://feeds.npr.org/1001/rss.xml', engine: 'npr', label: 'NPR News', topics: ['TOP', 'WORLD'] },
  { url: 'https://www.theguardian.com/world/rss', engine: 'guardian', label: 'The Guardian', topics: ['TOP', 'WORLD'] },
  { url: 'https://rss.dw.com/xml/rss-en-world', engine: 'dw', label: 'DW World', topics: ['TOP', 'WORLD'] },
  { url: 'https://www.aljazeera.com/xml/rss/all.xml', engine: 'aljazeera', label: 'Al Jazeera', topics: ['TOP', 'WORLD'] },
  { url: 'https://www.france24.com/en/rss', engine: 'france24', label: 'France 24', topics: ['TOP', 'WORLD'] },
  { url: 'https://www.politico.eu/feed/', engine: 'politico-eu', label: 'Politico EU', topics: ['TOP', 'WORLD'] },
  { url: 'https://theconversation.com/global/home-page.atom', engine: 'theconversation', label: 'The Conversation', topics: ['TOP', 'SCIENCE'] },
  { url: 'https://restofworld.org/feed/latest/', engine: 'restofworld', label: 'Rest of World', topics: ['TOP', 'TECHNOLOGY'] },
  // Topic-specific global feeds
  { url: 'https://feeds.bbci.co.uk/news/technology/rss.xml', engine: 'bbc', label: 'BBC Tech', topics: ['TECHNOLOGY'] },
  { url: 'https://feeds.npr.org/1019/rss.xml', engine: 'npr', label: 'NPR Tech', topics: ['TECHNOLOGY'] },
  { url: 'https://www.theguardian.com/uk/technology/rss', engine: 'guardian', label: 'The Guardian Tech', topics: ['TECHNOLOGY'] },
  { url: 'https://feeds.arstechnica.com/arstechnica/index', engine: 'arstechnica', label: 'Ars Technica', topics: ['TOP', 'TECHNOLOGY'] },
  { url: 'https://feeds.bbci.co.uk/news/science_and_environment/rss.xml', engine: 'bbc', label: 'BBC Science', topics: ['SCIENCE'] },
  { url: 'https://feeds.npr.org/1007/rss.xml', engine: 'npr', label: 'NPR Science', topics: ['SCIENCE'] },
  { url: 'https://www.theguardian.com/science/rss', engine: 'guardian', label: 'The Guardian Science', topics: ['SCIENCE'] },
  { url: 'https://feeds.arstechnica.com/arstechnica/science', engine: 'arstechnica', label: 'Ars Science', topics: ['SCIENCE'] },
  { url: 'https://feeds.bbci.co.uk/news/business/rss.xml', engine: 'bbc', label: 'BBC Business', topics: ['BUSINESS'] },
  { url: 'https://feeds.npr.org/1006/rss.xml', engine: 'npr', label: 'NPR Business', topics: ['BUSINESS'] },
  { url: 'https://www.theguardian.com/business/rss', engine: 'guardian', label: 'The Guardian Business', topics: ['BUSINESS'] },
  { url: 'https://lobste.rs/rss', engine: 'lobsters', label: 'Lobste.rs', topics: ['TECHNOLOGY'] },
];

export function getRegionalWireFeeds(regionCode: string, topic: string): WireFeedSpec[] {
  const t = (topic || 'TOP').toUpperCase();
  const normalizedTopic =
    t === 'TECHNOLOGY' || t === 'SCIENCE' || t === 'BUSINESS' || t === 'WORLD' ? t : 'TOP';

  const regionalPack =
    regionCode in REGIONAL_WIRE_PACKS
      ? REGIONAL_WIRE_PACKS[regionCode as keyof typeof REGIONAL_WIRE_PACKS]
      : [];

  const matchedRegional = regionalPack.filter(
    (feed) => !feed.topics || feed.topics.includes(normalizedTopic)
  );
  const matchedGlobal = GLOBAL_WIRE_PACKS.filter(
    (feed) => !feed.topics || feed.topics.includes(normalizedTopic)
  );

  // Deduplicate by feed URL preserving regional wires first
  const seen = new Set<string>();
  const combined: WireFeedSpec[] = [];
  for (const feed of [...matchedRegional, ...matchedGlobal]) {
    if (seen.has(feed.url)) continue;
    seen.add(feed.url);
    combined.push(feed);
  }

  return combined;
}

/**
 * Fetches topic-gated open community JSON feeds (`HN Algolia` and `Spaceflight News API v4`)
 * without consuming AI quotas.
 */
export async function fetchTopicJsonWires(
  topic: string,
  query: string | undefined,
  timeoutMs: number = 3_000,
  signal?: AbortSignal
): Promise<SearchResult[]> {
  const t = (topic || 'TOP').toUpperCase();
  if (t !== 'TECHNOLOGY' && t !== 'SCIENCE') return [];

  const results: SearchResult[] = [];
  const tasks: Promise<void>[] = [];

  if (t === 'TECHNOLOGY') {
    const q = query?.trim() ? encodeURIComponent(query.trim()) : '';
    const hnUrl = q
      ? `https://hn.algolia.com/api/v1/search?query=${q}&tags=story&hitsPerPage=8`
      : 'https://hn.algolia.com/api/v1/search_by_date?tags=front_page&hitsPerPage=8';
    tasks.push(
      (async () => {
        try {
          const res = await browserFetch(
            hnUrl,
            { headers: { Accept: 'application/json' }, signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(timeoutMs)]) },
            'firefox144'
          );
          if (!res.ok) return;
          const json = (await res.json()) as { hits?: Array<Record<string, unknown>> };
          const hits = Array.isArray(json.hits) ? json.hits : [];
          for (let i = 0; i < hits.length; i++) {
            const h = hits[i];
            const url = typeof h.url === 'string' && h.url ? h.url : `https://news.ycombinator.com/item?id=${String(h.objectID)}`;
            const title = typeof h.title === 'string' ? h.title : '';
            if (!title) continue;
            results.push({
              id: `hn-news-${String(h.objectID || i)}`,
              title: decodeHtmlEntities(title),
              url,
              displayedUrl: getDisplayUrl(url),
              snippet: cleanMarkdownSnippet(String(h.story_text || title), 220),
              engine: 'hackernews',
              category: 'news',
              publishedDate: typeof h.created_at === 'string' ? h.created_at.slice(0, 10) : undefined,
              rankPosition: i,
            });
          }
        } catch {
          // Ignore single wire failure
        }
      })()
    );
  }

  if (t === 'SCIENCE' || t === 'TECHNOLOGY') {
    const qParam = query?.trim() ? `&search=${encodeURIComponent(query.trim())}` : '';
    const spaceUrl = `https://api.spaceflightnewsapi.net/v4/articles/?limit=6${qParam}`;
    tasks.push(
      (async () => {
        try {
          const res = await browserFetch(
            spaceUrl,
            { headers: { Accept: 'application/json' }, signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(timeoutMs)]) },
            'firefox144'
          );
          if (!res.ok) return;
          const json = (await res.json()) as { results?: Array<Record<string, unknown>> };
          const list = Array.isArray(json.results) ? json.results : [];
          for (let i = 0; i < list.length; i++) {
            const a = list[i];
            const url = typeof a.url === 'string' ? a.url : '';
            const title = typeof a.title === 'string' ? a.title : '';
            if (!url || !title) continue;
            results.push({
              id: `snapi-${String(a.id || i)}`,
              title: decodeHtmlEntities(title),
              url,
              displayedUrl: getDisplayUrl(url),
              snippet: cleanMarkdownSnippet(String(a.summary || title), 240),
              engine: 'spaceflightnews',
              category: 'news',
              publishedDate: typeof a.published_at === 'string' ? a.published_at.slice(0, 10) : undefined,
              thumbnail: typeof a.image_url === 'string' ? a.image_url : undefined,
              rankPosition: i,
            });
          }
        } catch {
          // Ignore single wire failure
        }
      })()
    );
  }

  await Promise.allSettled(tasks);
  return results;
}

/**
 * Fetches explicit-query Substack articles (`item.type === 'post'`) via `firefox144`.
 * Gated strictly to explicit `?q=` queries.
 */
export async function fetchSubstackPosts(
  query: string,
  timeoutMs: number = 3_500,
  signal?: AbortSignal
): Promise<SearchResult[]> {
  const cleanQ = query.trim();
  if (!cleanQ) return [];

  try {
    const url = `https://substack.com/api/v1/top/search?query=${encodeURIComponent(cleanQ)}&page=0`;
    const timeoutSig = AbortSignal.timeout(Math.max(200, timeoutMs));
    const combinedSig = signal ? AbortSignal.any([signal, timeoutSig]) : timeoutSig;
    const res = await browserFetch(
      url,
      {
        method: 'GET',
        headers: buildBrowserHeaders('en-US,en;q=0.9', {
          Accept: 'application/json',
          Referer: 'https://substack.com/',
        }),
        signal: combinedSig,
      },
      'firefox144'
    );
    if (!res.ok) return [];

    const json = (await res.json()) as { results?: Array<Record<string, unknown>> };
    const list = Array.isArray(json.results) ? json.results : [];
    const mapped: SearchResult[] = [];

    for (let i = 0; i < list.length; i++) {
      const entry = list[i];
      if (entry?.type !== 'post') continue;
      const post = (entry.post && typeof entry.post === 'object' ? entry.post : entry) as Record<
        string,
        unknown
      >;
      const postUrl =
        typeof post.canonical_url === 'string'
          ? post.canonical_url
          : typeof post.url === 'string'
          ? post.url
          : '';
      const title = typeof post.title === 'string' ? post.title : '';
      if (!postUrl || !title) continue;

      mapped.push({
        id: `substack-${i}-${Date.now()}`,
        title: decodeHtmlEntities(title),
        url: postUrl,
        displayedUrl: getDisplayUrl(postUrl),
        snippet: cleanMarkdownSnippet(String(post.subtitle || post.truncated_body_text || title), 260),
        engine: 'substack',
        category: 'news',
        publishedDate:
          typeof post.post_date === 'string' ? post.post_date.slice(0, 10) : undefined,
        rankPosition: mapped.length,
      });
    }

    return mapped.slice(0, 8);
  } catch {
    return [];
  }
}
