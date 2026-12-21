import { NextRequest, NextResponse } from 'next/server';
import { sameOrigin } from '@/lib/provider-credentials';
import {
  loadSearchProfile,
  resetSearchProfile,
  saveSearchProfile,
} from '@/lib/search/profile';
import {
  DEFAULT_SEARCH_PROFILE,
  ProfileValidationError,
} from '@/lib/search/profile-schema';
import { snapshotRedactedCooldowns } from '@/lib/server-cache';

export const dynamic = 'force-dynamic';

const MAX_CONFIG_BYTES = 64 * 1024;
const HEADERS = {
  'Cache-Control': 'private, no-store',
  Vary: 'Cookie, Origin',
};

export async function GET(req: NextRequest) {
  if (!sameOrigin(req, false, { requireLoopbackFallback: true })) {
    return NextResponse.json(
      { error: 'Same-origin loopback request required' },
      { status: 403, headers: HEADERS }
    );
  }

  const profile = await loadSearchProfile();
  return NextResponse.json(
    {
      profile,
      defaults: DEFAULT_SEARCH_PROFILE,
      displayPath: '~/.pharol/config.json',
      liveCooldowns: snapshotRedactedCooldowns(),
    },
    { headers: HEADERS }
  );
}

export async function PUT(req: NextRequest) {
  if (!sameOrigin(req, true, { requireLoopbackFallback: true })) {
    return NextResponse.json(
      { error: 'Same-origin loopback request required' },
      { status: 403, headers: HEADERS }
    );
  }

  if (!req.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    return NextResponse.json(
      { error: 'JSON request required' },
      { status: 415, headers: HEADERS }
    );
  }

  try {
    const reader = req.body?.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    if (reader) {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > MAX_CONFIG_BYTES) {
          await reader.cancel();
          return NextResponse.json(
            { error: 'Profile payload exceeds 64 KB limit' },
            { status: 413, headers: HEADERS }
          );
        }
        chunks.push(value);
      }
    }

    const rawText = Buffer.concat(chunks).toString('utf8');
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return NextResponse.json(
        { error: 'Configuration body must be valid JSON' },
        { status: 400, headers: HEADERS }
      );
    }

    const candidate =
      parsed && typeof parsed === 'object' && !Array.isArray(parsed) && 'profile' in parsed
        ? (parsed as Record<string, unknown>).profile
        : parsed;

    const saved = await saveSearchProfile(candidate);
    return NextResponse.json({ profile: saved }, { headers: HEADERS });
  } catch (error) {
    if (error instanceof ProfileValidationError) {
      return NextResponse.json(
        { error: error.message, details: error.details },
        { status: 400, headers: HEADERS }
      );
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to save configuration' },
      { status: 400, headers: HEADERS }
    );
  }
}

export async function DELETE(req: NextRequest) {
  if (!sameOrigin(req, true, { requireLoopbackFallback: true })) {
    return NextResponse.json(
      { error: 'Same-origin loopback request required' },
      { status: 403, headers: HEADERS }
    );
  }

  const profile = await resetSearchProfile();
  return NextResponse.json({ profile }, { headers: HEADERS });
}
