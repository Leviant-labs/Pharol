import { parseJinaMarkdownToReader } from '../../search-engine';
import { extractDomain } from '../../search/fusion';
import type { ReaderContent } from '../../search-types';

/**
 * Converts Markdown or extracted article body text into Pharol's normalized `ReaderContent`.
 */
export function markdownToReaderContent(
  markdownOrText: string,
  resolvedUrl: string,
  extractor: NonNullable<ReaderContent['extractor']>,
  overrideTitle?: string
): ReaderContent | null {
  const trimmed = markdownOrText?.trim();
  if (!trimmed || trimmed.length < 180) return null;

  const parsed = parseJinaMarkdownToReader(`Markdown Content:\n${trimmed}`, resolvedUrl);
  if (parsed.paragraphs.length === 0) return null;

  const totalWords = parsed.paragraphs.join(' ').split(/\s+/).length;
  const domain = extractDomain(resolvedUrl);

  return {
    url: resolvedUrl,
    resolvedUrl,
    title: overrideTitle?.trim() || parsed.title || domain,
    publishedTime: parsed.publishedTime,
    siteName: domain,
    heroImage: parsed.heroImage,
    paragraphs: parsed.paragraphs,
    blocks: parsed.blocks,
    readingTimeMinutes: Math.max(1, Math.round(totalWords / 210)),
    type: 'article',
    extractor,
    isFallback: false,
  };
}
