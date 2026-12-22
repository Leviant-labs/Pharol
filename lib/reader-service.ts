import * as cheerio from 'cheerio';
import { exaReaderAdapter } from './providers/ai/exa';
import { firecrawlReaderAdapter } from './providers/ai/firecrawl';
import { jinaReaderAdapter } from './providers/ai/jina';
import { keenableReaderAdapter } from './providers/ai/keenable';
import { parallelReaderAdapter } from './providers/ai/parallel';
import { tavilyReaderAdapter } from './providers/ai/tavily';
import { youReaderAdapter } from './providers/ai/you';
import {
  decodeGoogleNewsUrl,
  extractGoogleNewsToken,
} from './providers/news/gnews-decoder';
import type { AdapterExecutionContext, ProviderOutcome, ReaderAdapter } from './providers/types';
import type { ReaderBlock, ReaderContent, UserProviderConfig } from './search-types';
import { resolveProviderConfig, type ProviderContext } from './provider-config';
import { loadSearchProfile } from './search/profile';
import { ARXIV_403_MS, executeWithKeylessFirst } from './search/runtime';
import { GNewsUrlCache } from './search/storage';
import { validateFeedUrl } from './search/url-utils';
import {
  getCachedTtlValue,
  getRuntimeStores,
  isCooldownActive,
  recordCooldown,
  recordSuccess,
  runSingleFlight,
  setCachedTtlValue,
  sha256Prefix12,
} from './server-cache';
import {
  classifySourceAccess,
  decodeHtmlEntities,
  extractBingTargetUrl,
  extractDomain,
  hasSubscriptionJsonLd,
  isDeepWikiErrorText,
  parseJinaMarkdownToReader,
  parseMcpJsonRpcPayload,
} from './search-engine';

const READER_ADAPTERS = new Map<string, ReaderAdapter>([
  ['jina-reader', jinaReaderAdapter],
  ['keenable', keenableReaderAdapter],
  ['firecrawl', firecrawlReaderAdapter],
  ['tavily', tavilyReaderAdapter],
  ['parallel', parallelReaderAdapter],
  ['exa', exaReaderAdapter],
  ['you', youReaderAdapter],
]);

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 6000,
  signal?: AbortSignal
): Promise<Response> {
  const effectiveTimeoutMs = Math.max(1, Math.floor(timeoutMs));
  const timeoutSignal = AbortSignal.timeout(effectiveTimeoutMs);
  const combinedSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

  const fetchPromise = fetch(url, { ...options, signal: combinedSignal });
  let onAbort: (() => void) | undefined;
  const abortPromise = new Promise<never>((_, reject) => {
    if (combinedSignal.aborted) {
      reject(combinedSignal.reason ?? new DOMException('Aborted', 'AbortError'));
      return;
    }
    onAbort = () => reject(combinedSignal.reason ?? new DOMException('Aborted', 'AbortError'));
    combinedSignal.addEventListener('abort', onAbort, { once: true });
  });
  // Avoid unhandled rejections if the fetch settles first and the deadline later fires.
  abortPromise.catch(() => {});

  try {
    return await Promise.race([fetchPromise, abortPromise]);
  } finally {
    if (onAbort) combinedSignal.removeEventListener('abort', onAbort);
    fetchPromise.catch(() => {});
  }
}

async function fetchPublicWithRedirects(
  initialUrl: string,
  options: RequestInit = {},
  totalRedirectBudgetMs = 5000,
  maxRedirects = 5,
  signal?: AbortSignal
): Promise<{ res: Response; finalUrl: string }> {
  const hopDeadline = Date.now() + Math.max(1, Math.floor(totalRedirectBudgetMs));
  let currentUrl = initialUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (!validateFeedUrl(currentUrl)) {
      throw new ReaderError(
        'invalid_url',
        'Reader requires a public HTTP(S) URL without embedded credentials'
      );
    }
    if (signal?.aborted) {
      throw new ReaderError('unavailable', 'Reader deadline exceeded');
    }
    const hopRemaining = hopDeadline - Date.now();
    if (hopRemaining <= 0) {
      throw new ReaderError('unavailable', 'Reader deadline exceeded');
    }
    const res = await fetchWithTimeout(
      currentUrl,
      { ...options, redirect: 'manual' },
      hopRemaining,
      signal
    );
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location || hop === maxRedirects) {
        return { res, finalUrl: currentUrl };
      }
      const nextUrl = new URL(location, currentUrl).toString();
      if (!validateFeedUrl(nextUrl)) {
        throw new ReaderError(
          'invalid_url',
          'Resolved redirect target must be a public HTTP(S) URL'
        );
      }
      currentUrl = nextUrl;
      continue;
    }
    return { res, finalUrl: res.url && validateFeedUrl(res.url) ? res.url : currentUrl };
  }
  throw new ReaderError('unavailable', 'Too many redirects');
}

/**
 * Unwrap Bing or Google News redirect wrappers (`GNewsUrlCache` + `Fbv4je` RPC + HTML fallback)
 */
async function resolveTargetUrl(
  rawUrl: string,
  remainingMs: () => number,
  signal: AbortSignal
): Promise<string> {
  const unwrapped = extractBingTargetUrl(rawUrl);
  if (unwrapped !== rawUrl) return unwrapped;

  let isGoogleNewsHost = false;
  try {
    isGoogleNewsHost = new URL(rawUrl).hostname.toLowerCase() === 'news.google.com';
  } catch {
    return rawUrl;
  }

  if (isGoogleNewsHost) {
    if (signal.aborted || remainingMs() <= 0) return rawUrl;
    const token = extractGoogleNewsToken(rawUrl);
    const cache = new GNewsUrlCache();
    if (token) {
      const cached = await cache.get(token);
      if (cached) return cached;
      const decodeTimeoutMs = Math.max(1, Math.min(2_000, Math.floor(remainingMs())));
      const decoded = await decodeGoogleNewsUrl(rawUrl, {
        timeoutMs: decodeTimeoutMs,
        signal,
      });
      if (decoded) {
        await cache.setMany({ [token]: decoded });
        return decoded;
      }
    }

    const fallbackBudgetMs = Math.min(3_000, remainingMs());
    if (fallbackBudgetMs > 0 && !signal.aborted) {
      try {
        const { res, finalUrl } = await fetchPublicWithRedirects(
          rawUrl,
          { headers: { 'User-Agent': BROWSER_UA } },
          fallbackBudgetMs,
          5,
          signal
        );
        if (finalUrl && !finalUrl.includes('news.google.com/')) {
          return finalUrl;
        }
        const html = await res.text();
        const canonical = html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i)?.[1];
        if (canonical && !canonical.includes('news.google.com/') && validateFeedUrl(canonical)) return canonical;
        const dataUrl = html.match(/data-n-au=["']([^"']+)["']/i)?.[1];
        if (dataUrl && dataUrl.startsWith('http') && validateFeedUrl(dataUrl)) return dataUrl;
      } catch (err) {
        if (err instanceof ReaderError && err.code === 'invalid_url') throw err;
        // continue with original
      }
    }
  }
  return rawUrl;
}

/**
 * Wikipedia specialized full-article extractor (MediaWiki Extracts API)
 */
async function tryWikipediaReader(
  targetUrl: string,
  remainingMs: () => number,
  signal?: AbortSignal
): Promise<ReaderContent | null> {
  const match = targetUrl.match(/^https?:\/\/([a-z]{2,3})\.wikipedia\.org\/wiki\/([^#?]+)/i);
  if (!match) return null;

  const lang = match[1];
  const slug = decodeURIComponent(match[2]);
  const budgetMs = Math.min(4_000, remainingMs());
  if (budgetMs <= 0 || signal?.aborted) return null;
  try {
    const apiUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&prop=extracts|pageimages|info&inprop=url&pithumbsize=1000&explaintext=1&titles=${encodeURIComponent(slug)}&format=json&redirects=1`;
    const res = await fetchWithTimeout(
      apiUrl,
      { headers: { 'User-Agent': 'SearXMinimal/1.0 (reader)' } },
      budgetMs,
      signal
    );
    if (!res.ok) return null;
    const data = await res.json();
    const pages = data.query?.pages || {};
    const page = Object.values(pages)[0] as any;
    if (!page || page.missing || !page.extract) return null;

    const rawExtract: string = page.extract;
    const blocks: ReaderBlock[] = [];
    const paragraphs: string[] = [];

    for (const line of rawExtract.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const h2Match = trimmed.match(/^==\s*([^=]+?)\s*==$/);
      const h3Match = trimmed.match(/^===\s*([^=]+?)\s*===$/);
      if (h3Match) {
        blocks.push({ type: 'h3', text: h3Match[1] });
        paragraphs.push(h3Match[1]);
      } else if (h2Match) {
        const heading = h2Match[1];
        if (['See also', 'References', 'External links', 'Further reading', 'Notes'].includes(heading)) {
          break;
        }
        blocks.push({ type: 'h2', text: heading });
        paragraphs.push(heading);
      } else if (!trimmed.startsWith('=') && trimmed.length > 20) {
        blocks.push({ type: 'p', text: trimmed });
        paragraphs.push(trimmed);
      }
      if (blocks.length >= 65) break;
    }

    const words = paragraphs.join(' ').split(/\s+/).length;
    return {
      url: targetUrl,
      resolvedUrl: page.fullurl || targetUrl,
      title: page.title || slug.replace(/_/g, ' '),
      siteName: 'Wikipedia',
      heroImage: page.thumbnail?.source,
      paragraphs,
      blocks,
      readingTimeMinutes: Math.max(1, Math.round(words / 220)),
      type: 'article',
      extractor: 'wikipedia',
      isFallback: false,
    };
  } catch {
    return null;
  }
}

/**
 * arXiv specialized full abstract & metadata extractor
 */
async function tryArxivReader(
  targetUrl: string,
  remainingMs: () => number,
  signal?: AbortSignal
): Promise<ReaderContent | null> {
  const match = targetUrl.match(/arxiv\.org\/(?:abs|pdf)\/([0-9.]+(?:v\d+)?)/i);
  if (!match) return null;
  if (isCooldownActive('arxiv', 'keyless')) return null;
  const budgetMs = Math.min(4_500, remainingMs());
  if (budgetMs <= 0 || signal?.aborted) return null;
  const arxivId = match[1];
  try {
    const res = await fetchWithTimeout(
      `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(arxivId)}`,
      {},
      budgetMs,
      signal
    );
    if (res.status === 403 || res.status === 429) {
      recordCooldown('arxiv', 'keyless', ARXIV_403_MS, { reason: `HTTP ${res.status}` });
      return null;
    }
    if (!res.ok) return null;
    recordSuccess('arxiv', 'keyless');
    const xml = await res.text();
    const $ = cheerio.load(xml, { xmlMode: true });
    const entry = $('entry').first();
    if (entry.length === 0) return null;

    const title = entry.find('title').text().replace(/\s+/g, ' ').trim();
    const summary = entry.find('summary').text().replace(/\s+/g, ' ').trim();
    const published = entry.find('published').text().trim();
    const authors = entry
      .find('author > name')
      .map((_, el) => $(el).text().trim())
      .get()
      .join(', ');
    const categories = entry
      .find('category')
      .map((_, el) => $(el).attr('term'))
      .get()
      .filter(Boolean)
      .join(', ');

    const blocks: ReaderBlock[] = [
      { type: 'h2', text: 'Abstract' },
      { type: 'p', text: summary },
    ];
    if (categories) {
      blocks.push({ type: 'h3', text: 'Subject Categories' });
      blocks.push({ type: 'p', text: categories });
    }

    return {
      url: targetUrl,
      resolvedUrl: `https://arxiv.org/abs/${arxivId}`,
      title,
      byline: authors || undefined,
      publishedTime: published ? new Date(published).toLocaleDateString() : undefined,
      siteName: 'arXiv Preprint Archive',
      paragraphs: [summary],
      blocks,
      readingTimeMinutes: Math.max(2, Math.round(summary.split(/\s+/).length / 180)),
      type: 'article',
      pdfUrl: `https://arxiv.org/pdf/${arxivId}.pdf`,
      extractor: 'arxiv',
      isFallback: false,
    };
  } catch {
    return null;
  }
}

/**
 * GitHub README extractor for repository URLs
 */
async function tryGitHubReader(
  targetUrl: string,
  remainingMs: () => number,
  signal?: AbortSignal
): Promise<ReaderContent | null> {
  const match = targetUrl.match(/^https?:\/\/github\.com\/([^/]+)\/([^/?#]+)\/?$/i);
  if (!match) return null;
  const budgetMs = Math.min(4_000, remainingMs());
  if (budgetMs <= 0 || signal?.aborted) return null;
  const [, owner, repo] = match;
  try {
    const res = await fetchWithTimeout(
      `https://api.github.com/repos/${owner}/${repo}/readme`,
      { headers: { 'User-Agent': 'SearXMinimal-Reader', Accept: 'application/vnd.github.raw+json' } },
      budgetMs,
      signal
    );
    if (!res.ok) return null;
    const md = await res.text();
    const parsed = parseJinaMarkdownToReader(`Markdown Content:\n${md}`, targetUrl);
    return {
      url: targetUrl,
      title: `${owner}/${repo}`,
      siteName: 'GitHub',
      heroImage: parsed.heroImage,
      blocks: parsed.blocks,
      paragraphs: parsed.paragraphs,
      readingTimeMinutes: Math.max(1, Math.round(parsed.paragraphs.join(' ').split(/\s+/).length / 200)),
      type: 'article',
      extractor: 'github',
      isFallback: parsed.paragraphs.length === 0,
    };
  } catch {
    return null;
  }
}

/**
 * DeepWiki MCP wiki contents extractor for deepwiki.com/{owner}/{repo} URLs
 * Falls back cleanly to live GitHub README if DeepWiki has not indexed the repo yet.
 */
async function tryDeepWikiReader(
  targetUrl: string,
  remainingMs: () => number,
  signal?: AbortSignal
): Promise<ReaderContent | null> {
  const match = targetUrl.match(/^https?:\/\/deepwiki\.com\/([^/?#]+)\/([^/?#]+)/i);
  if (!match) return null;
  const [, owner, repo] = match;
  const repoSlug = `${owner}/${repo}`;
  const phaseBudgetMs = Math.min(4_500, remainingMs());
  const phaseDeadlineAt = Date.now() + phaseBudgetMs;
  const phaseRemainingMs = () => Math.max(0, Math.min(remainingMs(), phaseDeadlineAt - Date.now()));

  const fallbackToGitHub = async (): Promise<ReaderContent> => {
    const notice = `DeepWiki has not indexed ${repoSlug} yet. Showing the live GitHub repository README instead — click Original to trigger indexing on DeepWiki or connect via GitMCP (gitmcp.io/${repoSlug}).`;
    const ghFallback = await tryGitHubReader(`https://github.com/${repoSlug}`, phaseRemainingMs, signal);
    if (ghFallback && ghFallback.paragraphs.length > 0) {
      return {
        ...ghFallback,
        url: targetUrl,
        resolvedUrl: targetUrl,
        title: `${repoSlug} — Repository README`,
        siteName: 'DeepWiki → GitHub README',
        accessType: 'open',
        isFallback: true,
        fallbackNotice: notice,
      };
    }
    return {
      url: targetUrl,
      resolvedUrl: targetUrl,
      title: `${repoSlug} — DeepWiki Not Yet Indexed`,
      siteName: 'DeepWiki',
      paragraphs: [
        `DeepWiki has not built an architecture wiki for ${repoSlug} yet (this usually happens for new or low-star repositories).`,
        `You can open DeepWiki via Original above to request indexing, or query live repository files and documentation via GitMCP at https://gitmcp.io/${repoSlug}.`,
      ],
      readingTimeMinutes: 1,
      type: 'article',
      extractor: 'fallback',
      isFallback: true,
      fallbackNotice: `DeepWiki has not indexed ${repoSlug} yet, and no GitHub README was returned.`,
    };
  };

  if (phaseBudgetMs <= 0 || signal?.aborted) {
    return await fallbackToGitHub();
  }

  try {
    const res = await fetchWithTimeout(
      'https://mcp.deepwiki.com/mcp',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: {
            name: 'read_wiki_contents',
            arguments: { repoName: repoSlug },
          },
        }),
      },
      phaseBudgetMs,
      signal
    );
    if (!res.ok) return await fallbackToGitHub();
    const raw = await res.text();
    const md = parseMcpJsonRpcPayload(raw);
    if (!md || isDeepWikiErrorText(md) || md.length < 120) {
      return await fallbackToGitHub();
    }

    const parsed = parseJinaMarkdownToReader(`Markdown Content:\n${md}`, targetUrl);
    if (parsed.paragraphs.length === 0) {
      return await fallbackToGitHub();
    }

    const words = parsed.paragraphs.join(' ').split(/\s+/).length;
    return {
      url: targetUrl,
      resolvedUrl: targetUrl,
      title: `${repoSlug} — Architecture & Wiki`,
      siteName: 'DeepWiki',
      heroImage: parsed.heroImage,
      blocks: parsed.blocks,
      paragraphs: parsed.paragraphs,
      readingTimeMinutes: Math.max(1, Math.round(words / 210)),
      type: 'article',
      extractor: 'deepwiki',
      accessType: 'open',
      isFallback: false,
    };
  } catch {
    return await fallbackToGitHub();
  }
}

/**
 * Smart Readability-style HTML extraction using Cheerio
 */
function extractFromHtml(html: string, resolvedUrl: string): ReaderContent {
  const parsedTarget = new URL(resolvedUrl);
  const domain = parsedTarget.hostname.replace(/^www\./, '');
  const $ = cheerio.load(html);

  const ogTitle = $('meta[property="og:title"]').attr('content');
  const twitterTitle = $('meta[name="twitter:title"]').attr('content');
  const h1Text = $('h1').first().text().trim();
  const docTitle = $('title').text().trim();
  const title = decodeHtmlEntities(ogTitle || twitterTitle || h1Text || docTitle || domain);

  const ogSite = $('meta[property="og:site_name"]').attr('content');
  const siteName = ogSite || domain;

  const author =
    $('meta[name="author"]').attr('content') ||
    $('meta[property="article:author"]').attr('content') ||
    $('[rel="author"], .byline, [class*="author-name"]').first().text().trim() ||
    undefined;

  const publishedTime =
    $('meta[property="article:published_time"]').attr('content') ||
    $('meta[name="pubdate"]').attr('content') ||
    $('time').first().attr('datetime') ||
    $('time').first().text().trim() ||
    undefined;

  const ogImage = $('meta[property="og:image"]').attr('content');
  const twitterImage = $('meta[name="twitter:image"]').attr('content');
  const firstImg = $('article img, main img').first().attr('src');
  let heroImage = ogImage || twitterImage || firstImg || undefined;
  if (heroImage && heroImage.startsWith('/')) {
    heroImage = `${parsedTarget.origin}${heroImage}`;
  }

  const description =
    $('meta[name="description"]').attr('content') ||
    $('meta[property="og:description"]').attr('content') ||
    undefined;

  // Strip non-content boilerplate before scoring
  $(
    'script, style, noscript, nav, header, footer, aside, form, iframe, svg, button, [role="navigation"], [role="banner"], [role="contentinfo"], [class*="cookie"], [class*="popup"], [class*="modal"], [class*="newsletter"], [class*="subscribe"], [class*="comment"], [class*="related"], [class*="sidebar"], [class*="share"]'
  ).remove();

  // Score semantic containers first so high bestScore prunes link traversal on generic wrapper divs.
  // Descendant paragraph/link text lengths are aggregated once bottom-up (O(n)) so scoring any
  // candidate container is O(1) and pathological nested-div pages cannot trigger quadratic scans.
  type NodeTextStats = { pTextLen: number; linkTextLen: number; rawTextLen: number };
  const textStats = new WeakMap<object, NodeTextStats>();
  const computeTextStats = (node: any): NodeTextStats => {
    if (!node || typeof node !== 'object') {
      return { pTextLen: 0, linkTextLen: 0, rawTextLen: 0 };
    }
    if (node.type === 'text') {
      const stats: NodeTextStats = {
        pTextLen: 0,
        linkTextLen: 0,
        rawTextLen: typeof node.data === 'string' ? node.data.length : 0,
      };
      textStats.set(node, stats);
      return stats;
    }
    if (node.type !== 'tag' && node.type !== 'root') {
      return { pTextLen: 0, linkTextLen: 0, rawTextLen: 0 };
    }
    let pTextLen = 0;
    let linkTextLen = 0;
    let rawTextLen = 0;
    for (const child of (node.children ?? []) as any[]) {
      const childStats = computeTextStats(child);
      pTextLen += childStats.pTextLen;
      linkTextLen += childStats.linkTextLen;
      rawTextLen += childStats.rawTextLen;
    }
    const name = typeof node.name === 'string' ? node.name.toLowerCase() : '';
    if (name === 'p' && rawTextLen > 40) {
      pTextLen += rawTextLen;
    } else if (name === 'a') {
      linkTextLen += rawTextLen;
    }
    const stats: NodeTextStats = { pTextLen, linkTextLen, rawTextLen };
    textStats.set(node, stats);
    return stats;
  };
  computeTextStats($.root()[0]);

  const semanticCandidates = $(
    'article, main, [role="main"], .article-body, .story-body, .entry-content, .post-content, #article-body'
  );
  let bestContainer = $('article').first();
  let bestScore = 0;

  const scoreElement = (el: any) => {
    const stats = textStats.get(el);
    if (!stats) return;
    if (stats.pTextLen <= bestScore) return;
    // Since linkTextLen >= 0, pTextLen - linkTextLen * 0.4 can never exceed pTextLen
    const score = stats.pTextLen - stats.linkTextLen * 0.4;
    if (score > bestScore) {
      bestScore = score;
      bestContainer = $(el);
    }
  };

  semanticCandidates.each((_, el) => {
    scoreElement(el);
  });

  if (bestScore < 600) {
    // Bound generic `section, div` inspection: skip element-heavy layout shells, tiny text
    // nodes, and single-child wrapper chains, and evaluate at most 120 plausible containers.
    const MAX_GENERIC_CANDIDATES = 120;
    const MIN_GENERIC_TEXT_CHARS = 140;
    const MAX_DIRECT_CHILD_DIVS = 40;
    let evaluated = 0;

    $('section, div').each((_, el) => {
      if (evaluated >= MAX_GENERIC_CANDIDATES) return false;
      const children = ((el as any).children ?? []) as any[];
      let directDivChildren = 0;
      let elementChildren = 0;
      let singleChildIsWrapper = false;

      for (const child of children) {
        if (child?.type !== 'tag') continue;
        elementChildren++;
        if (child.name === 'div') {
          directDivChildren++;
          if (directDivChildren > MAX_DIRECT_CHILD_DIVS) break;
        }
        singleChildIsWrapper =
          elementChildren === 1 && (child.name === 'div' || child.name === 'section');
      }

      if (directDivChildren > MAX_DIRECT_CHILD_DIVS) return;
      if (elementChildren === 1 && singleChildIsWrapper) return;

      const stats = textStats.get(el);
      if (!stats || stats.rawTextLen < MIN_GENERIC_TEXT_CHARS) return;

      evaluated++;
      scoreElement(el);
    });
  }

  if (bestContainer.length === 0 || bestScore < 120) {
    bestContainer = $('body');
  }

  const blocks: ReaderBlock[] = [];
  const paragraphs: string[] = [];
  const seenText = new Set<string>();

  bestContainer.find('h2, h3, h4, p, blockquote, pre, ul, ol').each((_, el) => {
    const tag = el.tagName?.toLowerCase();
    if (tag === 'ul' || tag === 'ol') {
      const items = $(el)
        .children('li')
        .map((__, li) => decodeHtmlEntities($(li).text().trim()))
        .get()
        .filter((t) => t.length > 15 && !t.toLowerCase().includes('cookie'));
      if (items.length > 0 && items.length <= 20) {
        blocks.push({ type: 'ul', text: items.join(' • '), items });
        paragraphs.push(items.map((it) => `• ${it}`).join('\n'));
      }
      return;
    }

    const rawText = $(el).text().trim();
    const clean = decodeHtmlEntities(rawText).replace(/\s+/g, ' ').trim();
    if (!clean || seenText.has(clean)) return;

    const lower = clean.toLowerCase();
    if (
      lower.includes('all rights reserved') ||
      lower.includes('accept cookies') ||
      lower.includes('javascript is disabled') ||
      lower.includes('enable javascript')
    ) {
      return;
    }

    if (tag === 'h2') {
      if (clean.length > 3 && clean.length < 180) {
        seenText.add(clean);
        blocks.push({ type: 'h2', text: clean });
        paragraphs.push(clean);
      }
    } else if (tag === 'h3' || tag === 'h4') {
      if (clean.length > 3 && clean.length < 180) {
        seenText.add(clean);
        blocks.push({ type: 'h3', text: clean });
        paragraphs.push(clean);
      }
    } else if (tag === 'blockquote') {
      if (clean.length > 20) {
        seenText.add(clean);
        blocks.push({ type: 'quote', text: clean });
        paragraphs.push(clean);
      }
    } else if (tag === 'pre') {
      if (clean.length > 15) {
        seenText.add(clean);
        blocks.push({ type: 'code', text: rawText });
        paragraphs.push(rawText);
      }
    } else if (clean.length > 35) {
      seenText.add(clean);
      blocks.push({ type: 'p', text: clean });
      paragraphs.push(clean);
    }
  });

  const totalWords = paragraphs.join(' ').split(/\s+/).length;
  return {
    url: resolvedUrl,
    resolvedUrl,
    title: title.trim(),
    byline: author ? decodeHtmlEntities(author) : undefined,
    publishedTime,
    siteName,
    heroImage,
    excerpt: description ? decodeHtmlEntities(description) : undefined,
    paragraphs: paragraphs.slice(0, 50),
    blocks: blocks.slice(0, 50),
    readingTimeMinutes: Math.max(1, Math.round(totalWords / 210)),
    type: 'article',
    extractor: 'direct',
    isFallback: paragraphs.length === 0,
  };
}

export class ReaderError extends Error {
  constructor(public readonly code: 'missing_url' | 'invalid_url' | 'unavailable', message: string) {
    super(message);
    this.name = 'ReaderError';
  }
}

export interface ReadWebpageOptions extends ProviderContext {
  /** End-to-end timeout budget for the entire extraction pipeline (default 15s). */
  timeoutMs?: number;
  /** Optional caller abort signal; cancels the caller wait without aborting shared single-flight work. */
  signal?: AbortSignal;
}

const READER_DEFAULT_TOTAL_TIMEOUT_MS = 15_000;
const READER_CACHE_TTL_MS = 300_000;
const READER_CACHE_MAX_ENTRIES = 60;
const READER_CREDENTIAL_FIELDS = [
  'jinaApiKey',
  'keenableApiKey',
  'firecrawlApiKey',
  'tavilyApiKey',
  'parallelApiKey',
  'exaApiKey',
  'youApiKey',
  'openDeepWikiUrl',
  'githubToken',
] as const;

function computeReaderCredentialHash(providers: UserProviderConfig): string {
  const parts: string[] = [];
  for (const field of READER_CREDENTIAL_FIELDS) {
    const value = providers[field];
    if (typeof value === 'string' && value.trim()) {
      parts.push(`${field}=${sha256Prefix12(value.trim())}`);
    }
  }
  if (parts.length === 0) return 'nokey';
  return sha256Prefix12(parts.join('&'));
}

function buildReaderCacheKey(normalizedUrl: string, providers: UserProviderConfig): string {
  return `reader:${sha256Prefix12(normalizedUrl)}:${computeReaderCredentialHash(providers)}`;
}

function awaitCallerSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(new ReaderError('unavailable', 'Unable to render readable content'));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(new ReaderError('unavailable', 'Unable to render readable content'));
    };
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

/**
 * Formats extracted `ReaderContent` as clean Markdown with headings, quotes, code fences, and lists.
 */
export function renderReaderMarkdown(content: ReaderContent): string {
  const parts: string[] = [];
  if (content.title) {
    parts.push(`# ${content.title}`);
  }

  const meta: string[] = [];
  if (content.siteName) meta.push(content.siteName);
  if (content.byline) meta.push(content.byline);
  if (content.publishedTime) meta.push(content.publishedTime);
  if (content.resolvedUrl || content.url) meta.push(content.resolvedUrl || content.url);
  if (meta.length > 0) {
    parts.push(`_${meta.join(' · ')}_`);
  }

  if (content.blocks && content.blocks.length > 0) {
    for (const block of content.blocks) {
      if (block.type === 'h2') {
        parts.push(`## ${block.text}`);
      } else if (block.type === 'h3') {
        parts.push(`### ${block.text}`);
      } else if (block.type === 'quote') {
        parts.push(
          block.text
            .split('\n')
            .map((line) => `> ${line}`)
            .join('\n')
        );
      } else if (block.type === 'code') {
        parts.push(`\`\`\`\n${block.text}\n\`\`\``);
      } else if (block.type === 'ul') {
        const items = block.items && block.items.length > 0 ? block.items : [block.text];
        parts.push(items.map((item) => `- ${item}`).join('\n'));
      } else if (block.text) {
        parts.push(block.text);
      }
    }
  } else {
    for (const paragraph of content.paragraphs) {
      if (paragraph) parts.push(paragraph);
    }
  }

  return parts.join('\n\n').trim();
}

export interface ReaderFormatOptions {
  format?: 'markdown' | 'text' | 'json';
  maxChars?: number;
  offset?: number;
  includeMetaHeader?: boolean;
}

export interface FormattedReaderOutput {
  text: string;
  totalChars: number;
  truncated: boolean;
  nextOffset?: number;
}

/**
 * Formats `ReaderContent` with optional `offset`/`maxChars` pagination and YAML frontmatter
 * so AI agents always see extractor, access state, and truncation status.
 */
export function formatReaderOutput(
  content: ReaderContent,
  options: ReaderFormatOptions = {}
): FormattedReaderOutput {
  const format = options.format ?? 'markdown';
  if (format === 'json') {
    const serialized = JSON.stringify(content);
    return { text: serialized, totalChars: serialized.length, truncated: false };
  }

  const fullBody =
    format === 'text'
      ? [content.title, ...content.paragraphs].filter(Boolean).join('\n\n')
      : renderReaderMarkdown(content);

  const totalChars = fullBody.length;
  const safeOffset =
    typeof options.offset === 'number' && Number.isFinite(options.offset) && options.offset > 0
      ? Math.min(Math.floor(options.offset), totalChars)
      : 0;
  const slice =
    typeof options.maxChars === 'number' && Number.isFinite(options.maxChars) && options.maxChars > 0
      ? fullBody.slice(safeOffset, safeOffset + Math.floor(options.maxChars))
      : fullBody.slice(safeOffset);
  const truncated = safeOffset + slice.length < totalChars;
  const nextOffset = truncated ? safeOffset + slice.length : undefined;

  if (format === 'markdown' && options.includeMetaHeader) {
    const metaLines = [
      '---',
      `url: ${content.resolvedUrl || content.url}`,
      `extractor: ${content.extractor || 'direct'}`,
      `access: ${content.accessType || 'unknown'}`,
      `accessBlocked: ${Boolean(content.accessBlocked)}`,
      `chars: ${totalChars}`,
      `truncated: ${truncated}`,
      ...(nextOffset !== undefined ? [`nextOffset: ${nextOffset}`] : []),
      '---',
    ];
    return {
      text: `${metaLines.join('\n')}\n\n${slice}`,
      totalChars,
      truncated,
      ...(nextOffset !== undefined ? { nextOffset } : {}),
    };
  }

  return {
    text: slice,
    totalChars,
    truncated,
    ...(nextOffset !== undefined ? { nextOffset } : {}),
  };
}

function classifyCloudflareOrChallenge(status: number, headers: Headers, rawHtml: string): boolean {
  const cfMitigated = (headers.get('cf-mitigated') || '').toLowerCase();
  if (cfMitigated === 'challenge') return true;
  if (status === 403 || status === 503) {
    if (
      /cf-browser-verification|just a moment|attention required|challenge-platform|__cf_chl_/i.test(
        rawHtml
      ) ||
      status === 503 ||
      (status === 403 && rawHtml.length < 25_000)
    ) {
      return true;
    }
  }
  return false;
}

export async function readWebpage(
  url: string,
  options: ReadWebpageOptions = {}
): Promise<ReaderContent> {
  const rawUrl = url.trim();
  if (!rawUrl) throw new ReaderError('missing_url', 'Missing target URL');
  const safeInitialUrl = validateFeedUrl(rawUrl);
  if (!safeInitialUrl) {
    throw new ReaderError(
      'invalid_url',
      'Reader requires a public HTTP(S) URL without embedded credentials'
    );
  }
  if (options.signal?.aborted) {
    throw new ReaderError('unavailable', 'Unable to render readable content');
  }

  const requestedTimeoutMs = options.timeoutMs;
  const totalTimeoutMs = Math.max(
    1,
    Math.floor(
      typeof requestedTimeoutMs === 'number' && Number.isFinite(requestedTimeoutMs)
        ? requestedTimeoutMs
        : READER_DEFAULT_TOTAL_TIMEOUT_MS
    )
  );
  const providers = resolveProviderConfig({
    ...(options.userConfig ? { userConfig: options.userConfig } : {}),
    ...(options.providerDefaults ? { providerDefaults: options.providerDefaults } : {}),
  });

  const cacheKey = buildReaderCacheKey(safeInitialUrl, providers);
  const readerCache = getRuntimeStores().readerCache;
  const cached = getCachedTtlValue<ReaderContent>(readerCache, cacheKey);
  if (cached) {
    return { ...cached };
  }

  // Shared single-flight extraction runs under its own deadline signal only — never a
  // single caller's AbortSignal — so one caller aborting cannot cancel other waiters.
  const sharedPromise = runSingleFlight(cacheKey, async () => {
    const deadlineAt = Date.now() + totalTimeoutMs;
    const remainingMs = () => Math.max(0, deadlineAt - Date.now());
    const signal = AbortSignal.timeout(totalTimeoutMs);
    const result = await extractReadableContent(
      rawUrl,
      safeInitialUrl,
      providers,
      remainingMs,
      signal
    );
    if (!result.isFallback && !result.accessBlocked && !signal.aborted) {
      setCachedTtlValue(
        readerCache,
        cacheKey,
        result,
        READER_CACHE_TTL_MS,
        READER_CACHE_MAX_ENTRIES
      );
    }
    return result;
  });

  return awaitCallerSignal(sharedPromise, options.signal);
}

async function extractReadableContent(
  rawUrl: string,
  initialUrl: string,
  providers: UserProviderConfig,
  remainingMs: () => number,
  signal: AbortSignal
): Promise<ReaderContent> {
  try {
    const profile = await loadSearchProfile();
    const targetUrl = await resolveTargetUrl(initialUrl, remainingMs, signal);
    if (!validateFeedUrl(targetUrl)) {
      throw new ReaderError(
        'invalid_url',
        'Resolved redirect target must be a public HTTP(S) URL'
      );
    }
    const parsedTarget = new URL(targetUrl);
    const domain = parsedTarget.hostname.replace(/^www\./, '');

    // 1. Direct Media / Embeds / PDFs
    const ytMatch = targetUrl.match(
      /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_\-]{11})/
    );
    if (ytMatch) {
      return {
        url: rawUrl,
        resolvedUrl: targetUrl,
        title: 'YouTube Video Presentation',
        siteName: 'YouTube',
        type: 'video',
        embedUrl: `https://www.youtube-nocookie.com/embed/${ytMatch[1]}`,
        paragraphs: ['Embedded privacy-enhanced stream from YouTube.'],
        readingTimeMinutes: 1,
      };
    }

    if (targetUrl.includes('archive.org/details/')) {
      const iaMatch = targetUrl.match(/archive\.org\/details\/([a-zA-Z0-9_\-]+)/);
      if (iaMatch) {
        return {
          url: rawUrl,
          resolvedUrl: targetUrl,
          title: 'Internet Archive Media Presentation',
          siteName: 'Internet Archive',
          type: 'video',
          embedUrl: `https://archive.org/embed/${iaMatch[1]}`,
          paragraphs: ['Stream from the Internet Archive public digital library.'],
          readingTimeMinutes: 1,
        };
      }
    }

    if (/\.(jpe?g|png|gif|webp|svg)(\?.*)?$/i.test(targetUrl)) {
      return {
        url: rawUrl,
        resolvedUrl: targetUrl,
        title: 'Full Resolution Image Preview',
        siteName: domain,
        type: 'image',
        heroImage: targetUrl,
        paragraphs: ['Direct public image render.'],
        readingTimeMinutes: 1,
      };
    }

    if (/\.pdf(\?.*)?$/i.test(targetUrl) || targetUrl.includes('arxiv.org/pdf/')) {
      if (targetUrl.includes('arxiv.org/pdf/')) {
        const arxivRes = await tryArxivReader(targetUrl, remainingMs, signal);
        if (arxivRes) return arxivRes;
      }
      return {
        url: rawUrl,
        resolvedUrl: targetUrl,
        title: 'Academic Document / PDF Paper',
        siteName: domain,
        type: 'pdf',
        pdfUrl: targetUrl,
        paragraphs: ['Rendered PDF document view. Direct download or stream available.'],
        readingTimeMinutes: 5,
      };
    }

    // 2. Specialized Open APIs (Wikipedia, arXiv, GitHub, DeepWiki)
    const wikiRes = await tryWikipediaReader(targetUrl, remainingMs, signal);
    if (wikiRes) return wikiRes;

    const arxivRes = await tryArxivReader(targetUrl, remainingMs, signal);
    if (arxivRes) return arxivRes;

    const deepwikiRes = await tryDeepWikiReader(targetUrl, remainingMs, signal);
    if (deepwikiRes) return deepwikiRes;

    const ghRes = await tryGitHubReader(targetUrl, remainingMs, signal);
    if (ghRes) return ghRes;

    // 3. Direct HTML Fetch + Raw Cloudflare / SPA Classification BEFORE extractFromHtml strips <noscript>
    const initialAccess = classifySourceAccess(targetUrl);
    let directResult: ReaderContent | null = null;
    let isSchemaSubscription = false;
    let httpStatus = 0;
    let hasCloudflareChallenge = false;
    let hasNoscriptOrSpaShell = false;

    const directFetchBudgetMs = Math.min(4_500, remainingMs());
    if (directFetchBudgetMs > 0 && !signal.aborted) {
      try {
        const { res, finalUrl } = await fetchPublicWithRedirects(
          targetUrl,
          {
            headers: {
              'User-Agent': BROWSER_UA,
              Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
              'Accept-Language': 'en-US,en;q=0.9',
            },
          },
          directFetchBudgetMs,
          5,
          signal
        );
        httpStatus = res.status;

        if (res.ok) {
          const contentType = res.headers.get('content-type') || '';
          if (contentType.includes('application/pdf')) {
            return {
              url: rawUrl,
              resolvedUrl: finalUrl,
              title: 'Document PDF',
              siteName: domain,
              type: 'pdf',
              pdfUrl: finalUrl,
              paragraphs: ['PDF stream ready for download or viewing.'],
              readingTimeMinutes: 5,
              accessType: initialAccess,
            };
          }

          const rawHtml = (await res.text()).slice(0, 512 * 1024);
          hasNoscriptOrSpaShell =
            /<noscript\b/i.test(rawHtml) ||
            /id=["'](?:root|app|__next)["']/i.test(rawHtml);
          isSchemaSubscription = hasSubscriptionJsonLd(rawHtml);
          hasCloudflareChallenge = classifyCloudflareOrChallenge(res.status, res.headers, rawHtml);
          directResult = extractFromHtml(rawHtml, finalUrl);
        } else if (res.status === 403 || res.status === 503) {
          const rawErrorHtml = (await res.text()).slice(0, 128 * 1024);
          hasCloudflareChallenge = classifyCloudflareOrChallenge(
            res.status,
            res.headers,
            rawErrorHtml
          );
        }
      } catch (err) {
        if (err instanceof ReaderError && err.code === 'invalid_url') throw err;
        // Fall through cleanly to failure-aware external extractors
      }
    }

    const detectedAccess =
      initialAccess === 'subscription' || isSchemaSubscription ? 'subscription' : initialAccess;

    const totalDirectChars = directResult ? directResult.paragraphs.join(' ').length : 0;
    if (directResult && directResult.paragraphs.length >= 2 && totalDirectChars >= 350) {
      return {
        ...directResult,
        url: rawUrl,
        resolvedUrl: targetUrl,
        accessType: detectedAccess,
      };
    }

    // Do not route subscription-gated articles through external extraction; return transparent notice
    if (
      detectedAccess === 'subscription' &&
      (httpStatus === 401 || httpStatus === 402 || httpStatus === 403 || totalDirectChars < 350)
    ) {
      return {
        url: rawUrl,
        resolvedUrl: targetUrl,
        title: directResult?.title || `Article on ${domain}`,
        siteName: domain,
        heroImage: directResult?.heroImage,
        excerpt: directResult?.excerpt,
        type: 'article',
        paragraphs: [
          directResult?.excerpt ||
            'This publisher requires an active subscription for full-article access.',
          'Use the Original link above to read or sign in directly on the publisher site.',
        ],
        readingTimeMinutes: 1,
        extractor: 'fallback',
        accessType: 'subscription',
        accessBlocked: true,
        isFallback: true,
      };
    }

    const buildFallbackNotice = (): ReaderContent => ({
      url: rawUrl,
      resolvedUrl: targetUrl,
      title: directResult?.title || `Article on ${domain}`,
      siteName: domain,
      heroImage: directResult?.heroImage,
      excerpt: directResult?.excerpt,
      type: 'article',
      paragraphs: [
        directResult?.excerpt ||
          'This publisher restricts automated server-side extraction or requires interactive browser authentication.',
        'Open the direct publisher link below to read the complete article.',
      ],
      readingTimeMinutes: 1,
      extractor: 'fallback',
      accessType: detectedAccess,
      accessBlocked: true,
      isFallback: true,
    });

    const remainingForExternal = remainingMs();
    if (remainingForExternal < 1_200 || signal.aborted) {
      if (directResult && directResult.paragraphs.length > 0) {
        return {
          ...directResult,
          url: rawUrl,
          resolvedUrl: targetUrl,
          accessType: detectedAccess,
        };
      }
      return buildFallbackNotice();
    }

    // 4. Failure-aware external extraction via shared CooldownLedger & keyless-first scheduler
    const isCfOrJsSpa =
      hasCloudflareChallenge || (totalDirectChars < 350 && hasNoscriptOrSpaShell);
    const tier1Chain = isCfOrJsSpa
      ? profile.reader.jsCloudflareChain
      : profile.reader.standardChain;

    const runResult = await executeWithKeylessFirst<ReaderContent | null>(
      tier1Chain,
      profile.reader.tier2Chain,
      profile.reader.strategy,
      {
        category: 'all',
        timeRange: 'all',
        region: 'global',
        page: 1,
        timeoutMs: Math.min(7_500, remainingForExternal),
        signal,
      },
      async (providerId, attemptCtx): Promise<ProviderOutcome<ReaderContent | null>> => {
        const adapter = READER_ADAPTERS.get(providerId);
        if (!adapter) {
          return { status: 'unsupported', data: null, tier: attemptCtx.tier };
        }
        return adapter.extract(targetUrl, attemptCtx);
      },
      {
        providerConfig: providers,
        slotDeadlineMs: Math.min(12_000, remainingForExternal),
        maxTier1Attempts: tier1Chain.length,
        maxTier2Attempts: 2,
      }
    );

    const externalReader =
      runResult.outcome?.status === 'ok' ? runResult.outcome.data : null;

    if (externalReader) {
      if (directResult?.heroImage && !externalReader.heroImage) {
        externalReader.heroImage = directResult.heroImage;
      }
      if (directResult?.byline && !externalReader.byline) {
        externalReader.byline = directResult.byline;
      }
      return {
        ...externalReader,
        url: rawUrl,
        resolvedUrl: targetUrl,
        accessType: detectedAccess,
      };
    }

    if (directResult && directResult.paragraphs.length > 0) {
      return {
        ...directResult,
        url: rawUrl,
        resolvedUrl: targetUrl,
        accessType: detectedAccess,
      };
    }

    return buildFallbackNotice();
  } catch (err) {
    if (err instanceof ReaderError) throw err;
    throw new ReaderError('unavailable', 'Unable to render readable content');
  }
}
