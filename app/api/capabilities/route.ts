import { NextResponse } from 'next/server';
import { getCapabilitiesEnvMap } from '@/lib/providers/manifest';
import { snapshotKeylessStatus } from '@/lib/server-cache';

export const dynamic = 'force-dynamic';

export async function GET() {
  const envKeysActive: Record<string, boolean> = {};
  for (const [key, envName] of Object.entries(getCapabilitiesEnvMap())) {
    envKeysActive[key] = Boolean(process.env[envName]);
  }
  envKeysActive.gemini = Boolean(process.env.GEMINI_API_KEY);

  return NextResponse.json(
    {
      envKeysActive,
      keylessStatus: snapshotKeylessStatus(),
      mcpEndpoint: '/api/mcp',
      openSearchUrl: '/opensearch.xml',
      searchTemplate: '/?q={searchTerms}',
    },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
}
