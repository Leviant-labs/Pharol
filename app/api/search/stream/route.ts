import { NextRequest, NextResponse } from 'next/server';
import { runMetasearch } from '@/lib/server-search';
import { parsePolicyOverridesFromParams } from '@/lib/search/profile-schema';
import { SearchCategory, SearchRegion, TimeRange } from '@/lib/search-types';
import { requestProviderContext } from '@/lib/provider-credentials';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const parsedOverrides = parsePolicyOverridesFromParams(searchParams);
  if (parsedOverrides.error) {
    return NextResponse.json(
      { error: parsedOverrides.error },
      { status: 400, headers: { 'Cache-Control': 'private, no-store' } }
    );
  }

  const rawQuery = searchParams.get('q')?.trim() || '';
  const category = (searchParams.get('category') as SearchCategory) || 'all';
  const enginesParam = searchParams.get('engines');
  const page = Number(searchParams.get('page') || '1');
  const timeRange = (searchParams.get('timeRange') as TimeRange) || 'all';
  const region = (searchParams.get('region') as SearchRegion) || 'auto';
  const acceptLanguage = searchParams.get('lang') || req.headers.get('accept-language') || undefined;
  const providerContext = requestProviderContext(req);

  const encoder = new TextEncoder();
  const searchController = new AbortController();
  const onRequestAbort = () => searchController.abort(req.signal.reason);
  if (req.signal.aborted) {
    searchController.abort(req.signal.reason);
  } else {
    req.signal.addEventListener('abort', onRequestAbort, { once: true });
  }
  let closed = false;

  const stream = new ReadableStream({
    async start(controller) {
      const sendEvent = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
          );
        } catch {
          closed = true;
        }
      };

      try {
        const finalResponse = await runMetasearch({
          rawQuery,
          category,
          enginesParam,
          page: Number.isFinite(page) ? page : 1,
          timeRange,
          region,
          acceptLanguage,
          policyOverrides: parsedOverrides.overrides,
          signal: searchController.signal,
          ...providerContext,
          onBatch: (partial) => {
            sendEvent('batch', partial);
          },
        });
        sendEvent('done', finalResponse);
      } catch (err) {
        sendEvent('error', {
          message: err instanceof Error ? err.message : 'Metasearch stream error',
        });
      } finally {
        req.signal.removeEventListener('abort', onRequestAbort);
        if (!closed) {
          closed = true;
          controller.close();
        }
      }
    },
    cancel() {
      closed = true;
      searchController.abort(new Error('Client cancelled search stream'));
      req.signal.removeEventListener('abort', onRequestAbort);
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'private, no-store, no-transform',
      Connection: 'keep-alive',
    },
  });
}
