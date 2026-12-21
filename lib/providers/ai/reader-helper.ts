import { parseJinaMarkdownToReader } from '../../search-engine';
import { extractDomain } from '../../search/fusion';
import type { ReaderBlock, ReaderContent } from '../../search-types';

const BOILERPLATE_PATTERNS = [
  /^Share on Make us preferred on Google/i,
  /^Subscribe to .+ newsletter/i,
  /^\(Subscribe to the .+ podcast/i,
  /^\[?Share:\]?$/i,
];

const SUBSCRIPTION_GATE_PATTERN = /A subscription is required to read this story/i;

export interface StrippedPreambleResult {
  cleaned: string;
  extractedTitle?: string;
  extractedPublishedTime?: string;
  subscriptionDetected?: boolean;
}

/**
 * Strips provider-specific wrapper headers and tracking/session preambles
 * (Keenable `session_id:`/`id: fch_...`, Jina `Title:`/`URL Source:`/`Final URL:`/`Published Time:`/`Markdown Content:`)
 * before normalizing article Markdown into `ReaderContent`.
 */
export function stripProviderPreamble(raw: string): StrippedPreambleResult {
  let text = (raw || '').replace(/\r\n/g, '\n');

  // Remove Keenable MCP session/result ID preamble lines
  text = text.replace(/^session_id:\s*\S.*$/gim, '');
  text = text.replace(/^id:\s*fch_[^\n]*$/gim, '');
  text = text.replace(/^\s+/, '');

  let extractedTitle: string | undefined;
  let extractedPublishedTime: string | undefined;

  // Peel Jina / wrapper metadata header block if present at the top
  const lines = text.split('\n');
  let cursor = 0;
  let sawHeaderLine = false;
  while (cursor < lines.length && cursor < 20) {
    const line = lines[cursor].trim();
    if (!line) {
      if (sawHeaderLine) {
        cursor++;
        continue;
      }
      cursor++;
      continue;
    }

    const titleMatch = line.match(/^Title:\s*(.+)$/i);
    if (titleMatch) {
      if (!extractedTitle) extractedTitle = titleMatch[1].trim();
      sawHeaderLine = true;
      cursor++;
      continue;
    }

    const pubMatch = line.match(/^Published Time:\s*(.+)$/i);
    if (pubMatch) {
      if (!extractedPublishedTime) extractedPublishedTime = pubMatch[1].trim();
      sawHeaderLine = true;
      cursor++;
      continue;
    }

    if (/^(?:URL Source|Final URL|Warning|Description|Author):\s*/i.test(line)) {
      sawHeaderLine = true;
      cursor++;
      continue;
    }

    if (/^Markdown Content:\s*$/i.test(line)) {
      sawHeaderLine = true;
      cursor++;
      break;
    }

    break;
  }

  const bodyLines = sawHeaderLine ? lines.slice(cursor) : lines;
  const cleaned = bodyLines.join('\n').trim();
  const subscriptionDetected = SUBSCRIPTION_GATE_PATTERN.test(cleaned);

  return {
    cleaned,
    extractedTitle,
    extractedPublishedTime,
    subscriptionDetected,
  };
}

function isBoilerplateLine(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  return BOILERPLATE_PATTERNS.some((pattern) => pattern.test(trimmed));
}

/**
 * Converts Markdown or extracted article body text into Pharol's normalized `ReaderContent`.
 */
export function markdownToReaderContent(
  markdownOrText: string,
  resolvedUrl: string,
  extractor: NonNullable<ReaderContent['extractor']>,
  overrideTitle?: string
): ReaderContent | null {
  const { cleaned, extractedTitle, extractedPublishedTime, subscriptionDetected } =
    stripProviderPreamble(markdownOrText);
  if (!cleaned || cleaned.length < 180) return null;

  const parsed = parseJinaMarkdownToReader(`Markdown Content:\n${cleaned}`, resolvedUrl);
  const filteredParagraphs = parsed.paragraphs.filter((p) => !isBoilerplateLine(p));
  const filteredBlocks: ReaderBlock[] = parsed.blocks.filter((b) =>
    b.type === 'ul'
      ? (b.items && b.items.length > 0) || !isBoilerplateLine(b.text)
      : !isBoilerplateLine(b.text)
  );
  if (filteredParagraphs.length === 0) return null;

  const totalWords = filteredParagraphs.join(' ').split(/\s+/).length;
  const domain = extractDomain(resolvedUrl);

  return {
    url: resolvedUrl,
    resolvedUrl,
    title: overrideTitle?.trim() || extractedTitle || parsed.title || domain,
    publishedTime: extractedPublishedTime || parsed.publishedTime,
    siteName: domain,
    heroImage: parsed.heroImage,
    paragraphs: filteredParagraphs,
    blocks: filteredBlocks,
    readingTimeMinutes: Math.max(1, Math.round(totalWords / 210)),
    type: 'article',
    extractor,
    ...(subscriptionDetected ? { accessType: 'subscription' as const } : {}),
    isFallback: false,
  };
}
