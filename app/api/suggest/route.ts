import { NextRequest, NextResponse } from 'next/server';
import { getSuggestions } from '@/lib/suggest-service';
import type { SearchRegion } from '@/lib/search-types';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const q = searchParams.get('q')?.trim() || '';
  const isOpenSearch = searchParams.get('format') === 'opensearch';
  const region = (searchParams.get('region') as SearchRegion) || 'auto';
  const acceptLanguage = searchParams.get('lang') || req.headers.get('accept-language') || undefined;

  const list = await getSuggestions(q, { region, acceptLanguage });
  return NextResponse.json(isOpenSearch ? [q, list] : { suggestions: list });
}
