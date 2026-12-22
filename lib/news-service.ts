import crypto from 'node:crypto';
import * as cheerio from 'cheerio';
import { resolveProviderConfig, type ProviderContext } from './provider-config';
import { exaAdapter } from './providers/ai/exa';
import { keenableAdapter } from './providers/ai/keenable';
import { tinyfishAdapter } from './providers/ai/tinyfish';
import { fetchGoogleNewsRss } from './providers/news/gnews-decoder';
import {
  fetchSubstackPosts,
  fetchTopicJsonWires,
  getRegionalWireFeeds,
} from './providers/news/regional-wires';
import type { ProviderAdapter } from './providers/types';
import { searchDuckDuckGoNews } from './providers/web/duckduckgo';
import {
  classifySourceAccess,
  decodeHtmlEntities,
  extractBingTargetUrl,
  extractDomain,
  extractTopicClusters,
  filterNewsByAccess,
  filterResultsBySyntax,
  cleanMarkdownSnippet,
  fuseAndRankResults,
  resolveLogicalDomain,
  resolveRegionProfile,
  type RegionProfile,
} from './search-engine';
import { loadSearchProfile } from './search/profile';
import type { CustomFeedConfig } from './search/opml';
import type { SearchProfile } from './search/profile-schema';
import { executeAiPoolSlot } from './search/runtime';
import { validateFeedUrl } from './search/url-utils';
import {
  computeCategoryKeyHash,
  getCachedTtlValue,
  getRuntimeStores,
  runSingleFlight,
  setCachedTtlValue,
} from './server-cache';
import type {
  EngineHealth,
  NewsAccessFilter,
  ParsedQuery,
  SearchPolicyOverrides,
  SearchRegion,
  SearchResult,
  TimeRange,
} from './search-types';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const CUSTOM_FEED_TIMEOUT_MS = 5_000;
const CUSTOM_FEED_MAX_BYTES = 2 * 1024 * 1024; // 2 MB
const NEWS_CACHE_TTL_MS = 120_000;
const NEWS_CACHE_MAX_ENTRIES = 60;

const NEWS_AI_ADAPTERS = new Map<string, ProviderAdapter>([
  ['tinyfish', tinyfishAdapter],
  ['exa', exaAdapter],
  ['keenable', keenableAdapter],
]);

async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 4500,
  signal?: AbortSignal
) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  const combinedSignal = signal
    ? AbortSignal.any([signal, controller.signal])
    : controller.signal;
  try {
    return await fetch(url, { ...options, signal: combinedSignal });
  } finally {
    clearTimeout(id);
  }
}

async function readResponseTextWithCap(res: Response, maxBytes: number): Promise<string | null> {
  const declaredLen = Number(res.headers.get('content-length'));
  if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
    return null;
  }

  if (!res.body) {
    const txt = await res.text();
    return Buffer.byteLength(txt, 'utf8') <= maxBytes ? txt : null;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = Buffer.concat(chunks.map((c) => Buffer.from(c)));
  return merged.toString('utf8');
}

function buildNewsProfileDigest(profile: SearchProfile): string {
  const news = profile.news;
  const category = profile.categories.news;
  const sortRecord = (record: Record<string, unknown>): Array<[string, unknown]> =>
    Object.entries(record).sort(([a], [b]) => a.localeCompare(b));
  const canonical = {
    news: {
      region: news.region,
      googleNewsDecode: news.googleNewsDecode,
      maxGoogleNewsDecodes: news.maxGoogleNewsDecodes,
      substackSearch: news.substackSearch,
      runOnEmptyQuery: news.runOnEmptyQuery,
      customFeeds: news.customFeeds.map((feed) => ({
        name: feed.name,
        url: feed.url,
        topic: feed.topic ?? '',
        enabled: feed.enabled,
      })),
    },
    category: {
      activeEngines: category.activeEngines,
      aiPool: category.aiPool ?? null,
    },
    fusion: {
      method: profile.fusion.method,
      rrfK: profile.fusion.rrfK,
      engineWeights: sortRecord(profile.fusion.engineWeights),
      engineFamilies: sortRecord(profile.fusion.engineFamilies),
    },
  };
  return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex').slice(0, 16);
}

function buildParsedQueryKeyPart(parsed?: ParsedQuery): string {
  if (!parsed) return '';
  return JSON.stringify([
    parsed.site ?? '',
    parsed.filetype ?? '',
    parsed.inTitle ?? '',
    parsed.exactPhrases ?? [],
    parsed.excludedTerms ?? [],
    parsed.timeRange ?? '',
    parsed.newsAccess ?? '',
    parsed.newsTopic ?? '',
    parsed.regionOverride ?? '',
  ]);
}

function awaitWithAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T | null> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.resolve(null);
  return new Promise<T | null>((resolve, reject) => {
    const onAbort = () => resolve(null);
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

function stripDiacritics(input: string): string {
  return input.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesWholeWord(normalizedHaystack: string, normalizedTerm: string): boolean {
  if (!normalizedTerm) return false;
  const rx = new RegExp(`(?<![a-z0-9])${escapeRegExp(normalizedTerm)}(?![a-z0-9])`, 'i');
  return rx.test(normalizedHaystack);
}

const SPORTS_QUERY_PATTERN = new RegExp(
  '(?<![a-z0-9])(' +
    [
      'futebol',
      'football',
      'soccer',
      'desporto',
      'esporte',
      'esportes',
      'sport',
      'sports',
      'fc porto',
      'fcp',
      'sl benfica',
      'benfica',
      'sporting',
      'sc braga',
      'vitoria sc',
      'boavista',
      'primeira liga',
      'liga portugal',
      'taca de portugal',
      'taca da liga',
      'champions',
      'liga dos campeoes',
      'liga europa',
      'conference league',
      'premier league',
      'la liga',
      'serie a',
      'bundesliga',
      'ligue 1',
      'selecao',
      'mundial',
      'world cup',
      'euro 20\\d\\d',
      'classico',
      'derbi',
      'derby',
      'golo',
      'golos',
      'penalti',
      'treinador',
      'arbitro',
      'mercado de transferencias',
      'transferencia',
      'estadio',
      'dragao',
      'alvalade',
      'feyenoord',
      'real madrid',
      'fc barcelona',
      'manchester united',
      'manchester city',
      'liverpool fc',
      'arsenal',
      'chelsea',
      'psg',
      'bayern',
      'juventus',
      'nba',
      'nfl',
      'nhl',
      'mlb',
      'f1',
      'formula 1',
      'motogp',
      'tenis',
      'tennis',
      'basquetebol',
      'basketball',
      'ciclismo',
      'cycling',
      'hoquei',
      'andebol',
      'voleibol',
      'rugby',
      'ufc',
      'mma',
      'boxe',
      'golfe',
      'golf',
      'olimpic[a-z]*',
      'olympic[a-z]*',
    ].join('|') +
    ')(?![a-z0-9])',
  'i'
);

export function isSportsQuery(query?: string | null, topic?: string | null): boolean {
  if (topic && topic.trim().toUpperCase() === 'SPORTS') return true;
  if (!query) return false;
  return SPORTS_QUERY_PATTERN.test(stripDiacritics(query));
}

const DEDICATED_SPORTS_DOMAINS = new Set([
  'abola.pt',
  'ojogo.pt',
  'record.pt',
  'maisfutebol.iol.pt',
  'zerozero.pt',
  'bolanarede.pt',
  'dominiodebola.com',
  'sporttv.pt',
  'ligaportugal.pt',
  'fpf.pt',
  'fcporto.pt',
  'slbenfica.pt',
  'sporting.pt',
  'scbraga.pt',
  'flashscore.pt',
  'flashscore.com',
  'sofascore.com',
  'desporto.sapo.pt',
  'espn.com',
  'espn.co.uk',
  'goal.com',
  'transfermarkt.com',
  'transfermarkt.pt',
  'marca.com',
  'as.com',
  'mundodeportivo.com',
  'sport.es',
  'lequipe.fr',
  'gazzetta.it',
  'skysports.com',
  'talksport.com',
  'bleacherreport.com',
  'theathletic.com',
  'ge.globo.com',
  'lance.com.br',
]);

const SPORTS_URL_PATH_PATTERN =
  /\/(desporto|esporte|esportes|futebol|football|soccer|sport|sports|bola-branca|primeira-liga|taca-de-portugal|taca-da-liga|champions|modalidades|apostas|prognosticos|selecao)(?:\/|$|-)/i;

const SPORTS_HEADLINE_PATTERN = new RegExp(
  '(?<![a-z0-9])(' +
    [
      'fc porto',
      'sl benfica',
      'sporting cp',
      'sc braga',
      'vitoria sc',
      'taca de portugal',
      'taca da liga',
      'liga portugal',
      'primeira liga',
      'liga feminina',
      'liga dos campeoes',
      'liga europa',
      'conference league',
      'premier league',
      'champions league',
      'selecao nacional',
      'oitavos[- ]de[- ]final',
      'quartos[- ]de[- ]final',
      'meias[- ]de[- ]final',
      'goleia',
      'goleou',
      'autogolo',
      'prolongamento',
      'penaltis?',
      'prognosticos?',
      'odds e apostas',
      '11 iniciais',
      'onze inicial',
      'estadio do dragao',
      'no dragao',
      'importancia do var',
      'fair play',
      'mercado de transferencias',
      'venda de bilhetes para o (?:fc |classico|derbi)',
      'classico com o fc',
      'primeiro classico',
      '1\\.o classico',
      'treinador do (?:fc |sl |sporting|benfica)',
      'feyenoord',
      'fc porto\\s*(?:x|vs|-)',
      '(?:x|vs|-)\\s*fc porto',
    ].join('|') +
    ')(?![a-z0-9])',
  'i'
);

const SPORTS_SCOREBOARD_PATTERN = /\b\d+\s*[-–]\s*\d+\b/;
const SPORTS_CONTEXT_WORD_PATTERN =
  /(?<![a-z0-9])(fc|sporting|benfica|porto|braga|jogo|jogos|liga|taca|golo|golos|classico|vitoria|derrota|empate|equipa|clube|treinador|jogador|adeptos|estadio)(?![a-z0-9])/i;

export type SportsNewsClassification = 'dedicated-sports' | 'sports-article' | 'general';

export function classifySportsNewsItem(
  item: Pick<
    SearchResult,
    'url' | 'publisherUrl' | 'sourceDomain' | 'title' | 'snippet' | 'displayedUrl'
  >
): SportsNewsClassification {
  const domain = resolveLogicalDomain(item);
  if (
    DEDICATED_SPORTS_DOMAINS.has(domain) ||
    Array.from(DEDICATED_SPORTS_DOMAINS).some((d) => domain.endsWith(`.${d}`))
  ) {
    return 'dedicated-sports';
  }

  try {
    const pathname = new URL(item.publisherUrl || item.url).pathname;
    if (SPORTS_URL_PATH_PATTERN.test(stripDiacritics(pathname))) {
      return 'dedicated-sports';
    }
  } catch {
    // ignore invalid URL
  }

  const normalizedText = stripDiacritics(`${item.title} ${item.snippet || ''}`);
  if (SPORTS_HEADLINE_PATTERN.test(normalizedText)) {
    return 'sports-article';
  }

  const normalizedTitle = stripDiacritics(item.title);
  if (
    SPORTS_SCOREBOARD_PATTERN.test(normalizedTitle) &&
    SPORTS_CONTEXT_WORD_PATTERN.test(normalizedTitle)
  ) {
    return 'sports-article';
  }

  return 'general';
}

const PT_CITY_CIVIC_QUERIES: Record<string, string> = {
  porto: 'cidade do Porto',
  lisboa: 'cidade de Lisboa',
  braga: 'cidade de Braga',
  guimaraes: 'cidade de Guimarães',
  coimbra: 'cidade de Coimbra',
  setubal: 'cidade de Setúbal',
  faro: 'cidade de Faro',
  aveiro: 'cidade de Aveiro',
  leiria: 'cidade de Leiria',
  viseu: 'cidade de Viseu',
  evora: 'cidade de Évora',
  funchal: 'cidade do Funchal',
  'ponta delgada': 'cidade de Ponta Delgada',
  portugal: 'Portugal política economia sociedade',
  brasil: 'Brasil política economia sociedade',
};

const INTL_CITY_CIVIC_QUERIES: Record<string, string> = {
  manchester: 'city of Manchester news council',
  liverpool: 'city of Liverpool news council',
  newcastle: 'Newcastle city council news',
  leeds: 'Leeds city council news',
  barcelona: 'ciudad de Barcelona ayuntamiento noticias',
  madrid: 'ciudad de Madrid ayuntamiento noticias',
  sevilla: 'ciudad de Sevilla ayuntamiento noticias',
  valencia: 'ciudad de Valencia ayuntamiento noticias',
  milan: 'city of Milan civic news',
  milano: 'città di Milano comune notizie',
  napoli: 'città di Napoli comune notizie',
  roma: 'città di Roma comune notizie',
  marseille: 'ville de Marseille mairie actualités',
  lyon: 'ville de Lyon mairie actualités',
};

/**
 * Builds an upstream news-engine query that avoids football-club homonym flooding
 * for bare city/country names (e.g. "porto" -> "cidade do Porto") while leaving
 * explicit sports queries untouched.
 */
export function buildUpstreamNewsQuery(
  query: string | undefined,
  topic: string,
  regionProfile: RegionProfile
): string {
  const trimmed = query?.trim();
  if (trimmed) {
    if (isSportsQuery(trimmed, topic)) {
      return trimmed;
    }
    const normalized = stripDiacritics(trimmed).replace(/\s+/g, ' ');
    if (PT_CITY_CIVIC_QUERIES[normalized]) {
      return PT_CITY_CIVIC_QUERIES[normalized];
    }
    if (INTL_CITY_CIVIC_QUERIES[normalized]) {
      return INTL_CITY_CIVIC_QUERIES[normalized];
    }
    return trimmed;
  }

  const defaultTopicQueries: Record<string, string> =
    regionProfile.lang === 'pt'
      ? {
          TOP: `${regionProfile.countryName} política economia sociedade`,
          TECHNOLOGY: `tecnologia inteligência artificial ${regionProfile.countryName}`,
          SCIENCE: `ciência investigação espaço ${regionProfile.countryName}`,
          BUSINESS: `economia mercados finanças ${regionProfile.countryName}`,
        }
      : {
          TOP: 'world breaking news politics economy',
          TECHNOLOGY: 'technology AI software cybersecurity news',
          SCIENCE: 'science space research discovery news',
          BUSINESS: 'global economy markets finance news',
        };

  return (
    defaultTopicQueries[topic.toUpperCase()] ||
    (regionProfile.lang === 'pt'
      ? `${regionProfile.countryName} política economia sociedade`
      : 'latest world news')
  );
}

function formatDateLabel(raw?: string | number): string | undefined {
  if (!raw) return undefined;
  try {
    const d = typeof raw === 'number' ? new Date(raw * 1000) : new Date(raw);
    if (isNaN(d.getTime())) return typeof raw === 'string' ? raw : undefined;
    return d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return undefined;
  }
}

async function fetchBingNewsRss(
  query: string,
  regionProfile: RegionProfile,
  signal?: AbortSignal
): Promise<SearchResult[]> {
  const items: SearchResult[] = [];
  try {
    const rssUrl = `https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=rss&cc=${encodeURIComponent(regionProfile.bingCc)}&setlang=${encodeURIComponent(regionProfile.bingLang)}`;
    const res = await fetchWithTimeout(
      rssUrl,
      {
        headers: {
          'User-Agent': BROWSER_UA,
          'Accept-Language': `${regionProfile.bingLang},${regionProfile.lang};q=0.9`,
          Accept: 'application/rss+xml, application/xml, text/xml',
        },
      },
      3500,
      signal
    );
    if (!res.ok) return items;
    const xml = await res.text();
    const $ = cheerio.load(xml, { xmlMode: true });

    $('item').each((i, el) => {
      if (i >= 18) return false;
      const rawTitle = $(el).find('title').text().trim();
      const rawLink = $(el).find('link').text().trim();
      const rawDesc = $(el).find('description').text().trim();
      const pubDate = $(el).find('pubDate').text().trim();
      const source = $(el).find('News\\:Source, source').text().trim() || '';
      const img =
        $(el).find('News\\:Image').text().trim() ||
        $(el).find('media\\:content, media\\:thumbnail').attr('url') ||
        '';

      const directUrl = extractBingTargetUrl(rawLink);
      if (!rawTitle || !directUrl || directUrl.includes('bing.com/news/')) return;

      const cleanTitle = decodeHtmlEntities(rawTitle);
      const cleanSnippet = decodeHtmlEntities(rawDesc) || cleanTitle;
      const domain = extractDomain(directUrl);

      items.push({
        id: `bing-news-${i}-${Date.now()}`,
        title: cleanTitle,
        url: directUrl,
        displayedUrl: source || domain,
        snippet: cleanSnippet,
        engine: 'bing-news',
        category: 'news',
        publishedDate: formatDateLabel(pubDate),
        author: source || domain,
        thumbnail: img || undefined,
        rankPosition: i,
      });
    });
  } catch {
    // ignore
  }
  return items;
}

function parseRssOrAtomXml(
  xml: string,
  feed: { engine: string; label: string },
  qTerms: string[]
): SearchResult[] {
  const $ = cheerio.load(xml, { xmlMode: true });
  const results: SearchResult[] = [];
  let idx = 0;

  const maybePush = (
    title: string,
    link: string,
    rawDesc: string,
    pubDate: string,
    thumb?: string
  ) => {
    if (idx >= 12) return;
    if (!title || !link || !link.startsWith('http')) return;
    const desc = cleanMarkdownSnippet(decodeHtmlEntities(rawDesc), 260);
    if (qTerms.length > 0) {
      const hay = stripDiacritics(`${title} ${desc}`);
      // Whole-word match prevents e.g. "porto" matching "desporto", "aeroporto", or "transporte"
      const allMatch = qTerms.every((term) => matchesWholeWord(hay, term));
      const keyTermMatch = qTerms.some((term) => term.length >= 5 && matchesWholeWord(hay, term));
      if (!allMatch && !keyTermMatch) return;
    }

    results.push({
      id: `${feed.engine}-${idx}-${Date.now()}`,
      title,
      url: link,
      displayedUrl: feed.label || extractDomain(link),
      snippet: desc || title,
      engine: feed.engine,
      category: 'news',
      publishedDate: formatDateLabel(pubDate),
      author: feed.label,
      thumbnail: thumb,
      rankPosition: idx,
    });
    idx++;
  };

  $('item').each((_, el) => {
    const title = decodeHtmlEntities($(el).find('title').text().trim());
    const link = $(el).find('link').text().trim();
    const rawDesc = $(el).find('description').text().trim();
    const pubDate = $(el).find('pubDate').text().trim();
    const thumb =
      $(el).find('media\\:thumbnail').attr('url') ||
      $(el).find('media\\:content').last().attr('url') ||
      $(el).find('enclosure').attr('url') ||
      undefined;
    maybePush(title, link, rawDesc, pubDate, thumb);
  });

  if (results.length === 0) {
    $('entry').each((_, el) => {
      const title = decodeHtmlEntities($(el).find('title').text().trim());
      const link = $(el).find('link[href]').attr('href')?.trim() || '';
      const rawDesc =
        $(el).find('summary').text().trim() || $(el).find('content').text().trim();
      const pubDate =
        $(el).find('published').text().trim() || $(el).find('updated').text().trim();
      maybePush(title, link, rawDesc, pubDate);
    });
  }

  return results;
}

async function fetchDirectWirePackFeeds(
  topic: string,
  query: string | undefined,
  regionProfile: RegionProfile,
  signal?: AbortSignal
): Promise<SearchResult[]> {
  const feeds = getRegionalWireFeeds(regionProfile.code, topic);
  const results: SearchResult[] = [];
  const qTerms = query
    ? stripDiacritics(query)
        .split(/\s+/)
        .filter((w) => w.length > 2)
    : [];

  await Promise.allSettled(
    feeds.map(async (feed) => {
      try {
        const res = await fetchWithTimeout(
          feed.url,
          { headers: { 'User-Agent': BROWSER_UA } },
          3500,
          signal
        );
        if (!res.ok) return;
        const xml = await res.text();
        results.push(...parseRssOrAtomXml(xml, feed, qTerms));
      } catch {
        // ignore single wire timeout/failure
      }
    })
  );

  return results;
}

async function fetchCustomUserFeeds(
  customFeeds: readonly CustomFeedConfig[],
  topic: string,
  query: string | undefined,
  signal?: AbortSignal
): Promise<SearchResult[]> {
  const normTopic = topic.trim().toUpperCase();
  const active = customFeeds.filter(
    (feed) =>
      feed.enabled &&
      Boolean(validateFeedUrl(feed.url)) &&
      (!feed.topic || feed.topic.trim().toUpperCase() === normTopic)
  );
  if (active.length === 0) return [];

  const qTerms = query
    ? stripDiacritics(query)
        .split(/\s+/)
        .filter((w) => w.length > 2)
    : [];
  const results: SearchResult[] = [];

  await Promise.allSettled(
    active.map(async (feed) => {
      const safeUrl = validateFeedUrl(feed.url);
      if (!safeUrl) return;
      try {
        const res = await fetchWithTimeout(
          safeUrl,
          {
            headers: {
              'User-Agent': BROWSER_UA,
              Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml',
            },
            redirect: 'error',
          },
          CUSTOM_FEED_TIMEOUT_MS,
          signal
        );
        if (!res.ok) return;
        const xml = await readResponseTextWithCap(res, CUSTOM_FEED_MAX_BYTES);
        if (!xml) return;
        results.push(
          ...parseRssOrAtomXml(
            xml,
            { engine: `custom:${extractDomain(safeUrl)}`, label: feed.name },
            qTerms
          )
        );
      } catch {
        // Ignore individual custom feed failures/redirects/timeouts
      }
    })
  );

  return results;
}

export interface NewsOptions extends ProviderContext {
  query?: string | null;
  topic?: string | null;
  access?: NewsAccessFilter;
  region?: SearchRegion;
  timeRange?: TimeRange;
  parsedQuery?: ParsedQuery;
  acceptLanguage?: string;
  policyOverrides?: SearchPolicyOverrides;
  signal?: AbortSignal;
  profile?: SearchProfile;
}

export interface NewsResponse {
  items: SearchResult[];
  featured: SearchResult | null;
  clusters: ReturnType<typeof extractTopicClusters>;
  region?: RegionProfile['code'];
  sourcesUsed: string[];
  engineHealth?: EngineHealth[];
}

export async function searchNews(options: NewsOptions = {}): Promise<NewsResponse> {
  const providers = resolveProviderConfig(options);
  const profile =
    options.profile && !options.policyOverrides
      ? options.profile
      : await loadSearchProfile(options.policyOverrides, 'news');
  const q = options.query?.trim();
  const topic = options.topic?.trim() || 'TOP';
  const accessParam = options.access || 'all';
  const timeRange: TimeRange = options.timeRange || options.parsedQuery?.timeRange || 'all';
  const langParam = options.acceptLanguage;

  // Explicit non-'auto' request overrides profile.news.region; incoming 'auto'/omitted yields to explicit profile.news.region
  const explicitProfileRegion =
    profile.news.region && profile.news.region !== 'auto' ? profile.news.region : undefined;
  const effectiveRegionInput: SearchRegion =
    options.region && options.region !== 'auto'
      ? options.region
      : explicitProfileRegion ?? 'auto';
  const regionProfile = resolveRegionProfile(effectiveRegionInput, q, langParam);

  const emptyResponse = (): NewsResponse => ({
    items: [],
    featured: null,
    clusters: [],
    region: regionProfile.code,
    sourcesUsed: [],
    engineHealth: [],
  });

  const cacheKey = JSON.stringify([
    'news',
    q ?? '',
    topic.toUpperCase(),
    accessParam,
    effectiveRegionInput,
    regionProfile.code,
    timeRange,
    langParam ?? '',
    buildNewsProfileDigest(profile),
    buildParsedQueryKeyPart(options.parsedQuery),
    computeCategoryKeyHash('news', providers),
  ]);

  if (options.signal?.aborted) return emptyResponse();

  const { newsCache } = getRuntimeStores();
  const cached = getCachedTtlValue<NewsResponse>(newsCache, cacheKey);
  if (cached) return cached;

  const executeNewsSearch = async (signal?: AbortSignal): Promise<NewsResponse> => {
    const effectiveQuery = buildUpstreamNewsQuery(q, topic, regionProfile);
    const sportsIntent = isSportsQuery(q, topic);
    const activeEngines = new Set(profile.categories.news.activeEngines.map((e) => e.toLowerCase()));
    const engineHealth: EngineHealth[] = [];

    const newsAiPool = profile.categories.news.aiPool;
    const runAiSlot =
      Boolean(q || profile.news.runOnEmptyQuery) &&
      Boolean(newsAiPool && newsAiPool.slots > 0);

    const lookbackHours =
      timeRange === 'day'
        ? 24
        : timeRange === 'week'
        ? 168
        : timeRange === 'month'
        ? 720
        : timeRange === 'year'
        ? 8760
        : 48;
    const startDateIso = new Date(Date.now() - lookbackHours * 3600_000).toISOString().slice(0, 10);
    const aiTimeRange: TimeRange = timeRange !== 'all' ? timeRange : 'week';

    try {
      const [gnewsRes, ddgRes, bingRes, rssRes, topicJsonRes, customRes, substackRes, aiRes] =
        await Promise.allSettled([
          activeEngines.has('google-news')
            ? fetchGoogleNewsRss({
                query: q || undefined,
                topic,
                region: regionProfile.code,
                decodeMode: profile.news.googleNewsDecode,
                maxDecodes: profile.news.maxGoogleNewsDecodes,
                signal,
              })
            : Promise.resolve([]),
          activeEngines.has('duckduckgo-news')
            ? searchDuckDuckGoNews(effectiveQuery, regionProfile.code, 3500, signal)
            : Promise.resolve([]),
          activeEngines.has('bing-news')
            ? fetchBingNewsRss(effectiveQuery, regionProfile, signal)
            : Promise.resolve([]),
          fetchDirectWirePackFeeds(topic, q, regionProfile, signal),
          fetchTopicJsonWires(topic, q, 3_000, signal),
          fetchCustomUserFeeds(profile.news.customFeeds, topic, q, signal),
          q && profile.news.substackSearch && activeEngines.has('substack')
            ? fetchSubstackPosts(q, 3_500, signal)
            : Promise.resolve([]),
          runAiSlot && newsAiPool
            ? executeAiPoolSlot(
                newsAiPool,
                effectiveQuery,
                {
                  category: 'news',
                  timeRange: aiTimeRange,
                  region: regionProfile.code,
                  page: 1,
                  exaCategory: 'news',
                  startPublishedDate: startDateIso,
                  domainType: 'news',
                  signal,
                },
                NEWS_AI_ADAPTERS,
                { providerConfig: providers }
              )
            : Promise.resolve(null),
        ]);

    const aiItems: SearchResult[] = [];
    if (aiRes.status === 'fulfilled' && aiRes.value) {
      for (const att of aiRes.value.attempts) {
        engineHealth.push({
          engine: att.providerId,
          label: att.providerId,
          status:
            att.status === 'ok'
              ? 'ok'
              : att.status === 'cooldown'
              ? 'cooldown'
              : att.status === 'empty'
              ? 'empty'
              : 'error',
          count:
            att.status === 'ok' && aiRes.value.providerId === att.providerId
              ? aiRes.value.outcome?.data.length ?? 0
              : 0,
          durationMs: att.durationMs,
          tier: att.tier,
        });
      }
      if (aiRes.value.outcome?.status === 'ok') {
        aiItems.push(...aiRes.value.outcome.data);
      }
    }

      const combined: SearchResult[] = [
        ...(gnewsRes.status === 'fulfilled' ? gnewsRes.value : []),
        ...(ddgRes.status === 'fulfilled' ? ddgRes.value : []),
        ...(bingRes.status === 'fulfilled' ? bingRes.value : []),
        ...(rssRes.status === 'fulfilled' ? rssRes.value : []),
        ...(topicJsonRes.status === 'fulfilled' ? topicJsonRes.value : []),
        ...(customRes.status === 'fulfilled' ? customRes.value : []),
        ...(substackRes.status === 'fulfilled' ? substackRes.value : []),
        ...aiItems,
      ];

      const annotated = combined
        .filter((item) => Boolean(item.url && item.url.startsWith('http')))
        .map((item) => ({
          ...item,
          accessType: classifySourceAccess(item.publisherUrl || item.url),
        }));

      // Unless user explicitly asked for sports, filter dedicated sports outlets & football noise
      let balanceCandidates: SearchResult[] = annotated;
      let sportsFallback: SearchResult[] = [];
      if (!sportsIntent) {
        const generalItems: SearchResult[] = [];
        for (const item of annotated) {
          if (classifySportsNewsItem(item) === 'general') {
            generalItems.push(item);
          } else {
            sportsFallback.push(item);
          }
        }
        if (generalItems.length >= 6) {
          balanceCandidates = generalItems;
          sportsFallback = [];
        } else {
          balanceCandidates = generalItems;
        }
      }

      const rankedGeneral = fuseAndRankResults(
        balanceCandidates,
        q || undefined,
        { regionCode: regionProfile.code, category: 'news' },
        profile.fusion
      );
      const rankedFallback =
        sportsFallback.length > 0
          ? fuseAndRankResults(
              sportsFallback,
              q || undefined,
              { regionCode: regionProfile.code, category: 'news' },
              profile.fusion
            )
          : [];
      const ranked = [...rankedGeneral, ...rankedFallback];
      const hasSyntaxFilters = Boolean(
        options.parsedQuery &&
          (options.parsedQuery.site ||
            options.parsedQuery.filetype ||
            options.parsedQuery.inTitle ||
            options.parsedQuery.exactPhrases.length > 0 ||
            options.parsedQuery.excludedTerms.length > 0)
      );
      const syntaxFiltered =
        timeRange !== 'all' || hasSyntaxFilters
          ? filterResultsBySyntax(
              ranked,
              options.parsedQuery ?? {
                raw: q || '',
                cleanQuery: q || '',
                exactPhrases: [],
                excludedTerms: [],
                timeRange,
              },
              timeRange
            )
          : ranked;
      const filtered = filterNewsByAccess(syntaxFiltered, accessParam);
      const clusters = extractTopicClusters(filtered);

      return {
        items: filtered,
        featured: filtered[0] || null,
        clusters,
        region: regionProfile.code,
        sourcesUsed: Array.from(new Set(filtered.flatMap((r) => r.engine.split(', ')))),
        engineHealth,
      };
    } catch {
      const fallbackItems: SearchResult[] = [
        {
          id: 'fallback-news-1',
          title: 'BBC World News — Live International Reporting',
          url: 'https://www.bbc.com/news/world',
          displayedUrl: 'bbc.com',
          snippet: 'Direct international journalism, policy updates, and verified field reports.',
          engine: 'bbc',
          category: 'news',
          publishedDate: 'Today',
          author: 'BBC News',
        },
        {
          id: 'fallback-news-2',
          title: 'Ars Technica — Technology, Science, and Policy Coverage',
          url: 'https://arstechnica.com/',
          displayedUrl: 'arstechnica.com',
          snippet: 'In-depth technical reporting on computing, hardware, spaceflight, and open-source software.',
          engine: 'arstechnica',
          category: 'news',
          publishedDate: 'Today',
          author: 'Ars Technica',
        },
      ];

      return {
        items: fallbackItems,
        featured: fallbackItems[0],
        clusters: extractTopicClusters(fallbackItems),
        sourcesUsed: ['bbc', 'arstechnica'],
        engineHealth: [],
      };
    }
  };

  const sharedResult = await awaitWithAbort(
    runSingleFlight(cacheKey, () => executeNewsSearch(undefined)),
    options.signal
  );
  if (!sharedResult) return emptyResponse();
  if (sharedResult.items.length > 0 && !options.signal?.aborted) {
    setCachedTtlValue(
      newsCache,
      cacheKey,
      sharedResult,
      NEWS_CACHE_TTL_MS,
      NEWS_CACHE_MAX_ENTRIES
    );
  }
  return sharedResult;
}
