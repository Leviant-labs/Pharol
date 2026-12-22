import { NextRequest, NextResponse } from 'next/server';
import { searchNews } from '@/lib/news-service';
import { requestProviderContext } from '@/lib/provider-credentials';
import { parseSearchSyntax } from '@/lib/search-engine';
import { parsePolicyOverridesFromParams } from '@/lib/search/profile-schema';
import type { NewsAccessFilter, SearchRegion, TimeRange } from '@/lib/search-types';

const VALID_TIME_RANGES = new Set<TimeRange>(['all', 'day', 'week', 'month', 'year']);

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const parsedOverrides = parsePolicyOverridesFromParams(params);
  if (parsedOverrides.error) {
    return NextResponse.json(
      { error: parsedOverrides.error },
      { status: 400, headers: { 'Cache-Control': 'private, no-store' } }
    );
  }

  const rawQuery = params.get('q')?.trim() || '';
  const parsed = rawQuery ? parseSearchSyntax(rawQuery) : undefined;
  const hasInlineModifiers = Boolean(
    parsed &&
      (parsed.bang ||
        parsed.timeRange ||
        parsed.regionOverride ||
        parsed.newsAccess ||
        parsed.newsTopic ||
        parsed.site ||
        parsed.inTitle ||
        parsed.exactPhrases.length > 0 ||
        parsed.excludedTerms.length > 0)
  );
  const query = parsed
    ? parsed.cleanQuery || (hasInlineModifiers ? undefined : rawQuery)
    : undefined;

  const rawTimeRange = params.get('timeRange')?.trim() as TimeRange | undefined;
  const paramTimeRange = rawTimeRange && VALID_TIME_RANGES.has(rawTimeRange) ? rawTimeRange : undefined;
  const effectiveTimeRange: TimeRange | undefined =
    parsed?.timeRange ?? (paramTimeRange && paramTimeRange !== 'all' ? paramTimeRange : undefined);

  const effectiveRegion: SearchRegion =
    parsed?.regionOverride ?? ((params.get('region') as SearchRegion) || 'auto');
  const effectiveTopic = parsed?.newsTopic ?? (params.get('topic') || undefined);
  const effectiveAccess: NewsAccessFilter =
    parsed?.newsAccess ?? ((params.get('access') as NewsAccessFilter) || 'all');

  const data = await searchNews({
    query,
    topic: effectiveTopic,
    access: effectiveAccess,
    region: effectiveRegion,
    timeRange: effectiveTimeRange,
    parsedQuery: parsed
      ? { ...parsed, timeRange: effectiveTimeRange ?? parsed.timeRange }
      : undefined,
    acceptLanguage: params.get('lang') || req.headers.get('accept-language') || undefined,
    policyOverrides: parsedOverrides.overrides,
    signal: req.signal,
    ...requestProviderContext(req),
  });
  return NextResponse.json(data, { headers: { 'Cache-Control': 'private, no-store' } });
}
