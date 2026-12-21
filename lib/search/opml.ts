import { validateFeedUrl } from './url-utils';

export interface CustomFeedConfig {
  name: string;
  url: string;
  topic?: string;
  enabled: boolean;
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)));
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function readXmlAttr(tag: string, attrName: string): string | undefined {
  const regex = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const match = tag.match(regex);
  if (!match) return undefined;
  const raw = match[1] ?? match[2] ?? '';
  return decodeXmlEntities(raw).trim();
}

/**
 * Parses an OPML subscription XML document using pure string/regex scanning
 * (browser-safe, zero Cheerio dependencies, and zero external entity resolution).
 * Drops invalid or private/loopback URLs via `validateFeedUrl` and caps at `maxFeeds`.
 */
export function parseOpmlFeeds(xml: string, maxFeeds: number = 25): CustomFeedConfig[] {
  if (typeof xml !== 'string' || !xml.trim()) return [];

  // Strip <!DOCTYPE ...> / <!ENTITY ...> declarations cleanly without evaluating entities
  const sanitizedXml = xml.replace(/<!(?:DOCTYPE|ENTITY)[^>]*>/gi, ' ');
  const feeds: CustomFeedConfig[] = [];
  const seenUrls = new Set<string>();
  const outlineRegex = /<outline\b([^>]*)>/gi;

  let match: RegExpExecArray | null;
  while ((match = outlineRegex.exec(sanitizedXml)) !== null) {
    if (feeds.length >= maxFeeds) break;
    const attrs = match[1] || '';
    const rawXmlUrl = readXmlAttr(attrs, 'xmlUrl');
    if (!rawXmlUrl) continue;

    const validatedUrl = validateFeedUrl(rawXmlUrl);
    if (!validatedUrl) continue;
    const dedupKey = validatedUrl.toLowerCase();
    if (seenUrls.has(dedupKey)) continue;
    seenUrls.add(dedupKey);

    const title = readXmlAttr(attrs, 'title');
    const text = readXmlAttr(attrs, 'text');
    const category = readXmlAttr(attrs, 'category');
    let fallbackName = 'Custom Feed';
    try {
      fallbackName = new URL(validatedUrl).hostname.replace(/^www\./, '');
    } catch {
      // Keep default label
    }

    const name = (title || text || fallbackName).slice(0, 80);
    const topic = category ? category.slice(0, 40) : undefined;
    feeds.push({
      name,
      url: validatedUrl,
      ...(topic ? { topic } : {}),
      enabled: true,
    });
  }

  return feeds;
}

/**
 * Serializes configured RSS feeds into an OPML 2.0 XML document.
 */
export function serializeOpmlFeeds(feeds: readonly CustomFeedConfig[]): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    '  <head>',
    '    <title>Pharol Custom News Feeds</title>',
    '  </head>',
    '  <body>',
  ];

  for (const feed of feeds) {
    const validatedUrl = validateFeedUrl(feed.url);
    if (!validatedUrl) continue;
    const nameAttr = escapeXmlAttr(feed.name || 'Custom Feed');
    const urlAttr = escapeXmlAttr(validatedUrl);
    const catAttr = feed.topic ? ` category="${escapeXmlAttr(feed.topic)}"` : '';
    lines.push(
      `    <outline text="${nameAttr}" title="${nameAttr}" type="rss" xmlUrl="${urlAttr}"${catAttr} />`
    );
  }

  lines.push('  </body>', '</opml>', '');
  return lines.join('\n');
}
