import { NextRequest, NextResponse } from 'next/server';
import {
  credentialKey, CREDENTIAL_TTL_SECONDS, isLocalVaultEnabledForHttp, openProviders,
  patchProviders, PROVIDER_COOKIE, providerOrigin, providerStatus, sameOrigin, sealProviders,
} from '@/lib/provider-credentials';
import {
  clearVaultCredentials, patchVaultCredentials, readVaultCredentials,
  VAULT_MAX_BYTES, validateAndPatchProviderConfig,
} from '@/lib/search/credentials-store';
import type { UserProviderConfig } from '@/lib/search-types';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' };
const cookieOptions = {
  httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict' as const,
  path: '/', maxAge: CREDENTIAL_TTL_SECONDS,
};

const MAX_COOKIE_JSON_BYTES = 2500;

function providerSources(
  cookieConfig: UserProviderConfig,
  vaultConfig: UserProviderConfig
): Record<string, string> {
  const effective = { ...vaultConfig, ...cookieConfig };
  const sources: Record<string, string> = {};
  for (const field of Object.keys(providerStatus(effective))) {
    const name = field as keyof UserProviderConfig;
    sources[field] = cookieConfig[name] ? 'cookie' : vaultConfig[name] ? 'vault' : 'none';
  }
  return sources;
}

function statusPayload(
  cookieConfig: UserProviderConfig,
  vaultConfig: UserProviderConfig,
  localVault: boolean
) {
  const effective = { ...vaultConfig, ...cookieConfig };
  return {
    configured: providerStatus(effective),
    sources: providerSources(cookieConfig, vaultConfig),
    vaultActive: localVault,
    usedBytes: Buffer.byteLength(JSON.stringify(cookieConfig)),
    vaultUsedBytes: Buffer.byteLength(JSON.stringify(vaultConfig)),
    maxBytes: MAX_COOKIE_JSON_BYTES,
    vaultMaxBytes: VAULT_MAX_BYTES,
    storageAvailable: localVault || Boolean(credentialKey()),
    expiresInHours: 8,
  };
}

function isVaultValidationError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return /Expected a provider settings object|Unknown provider setting:|Invalid value for|must be a trusted HTTPS URL|Combined provider settings are too large/.test(
    error.message
  );
}

export async function GET(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ error: 'Same-origin request required' }, { status: 403, headers });
  const localVault = isLocalVaultEnabledForHttp(req);
  let vaultConfig: UserProviderConfig = {};
  if (localVault) {
    try {
      vaultConfig = await readVaultCredentials();
    } catch {
      vaultConfig = {};
    }
  }
  const cookieConfig = openProviders(req.cookies.get(PROVIDER_COOKIE)?.value);
  return NextResponse.json(statusPayload(cookieConfig, vaultConfig, localVault), { headers });
}

export async function PATCH(req: NextRequest) {
  if (!sameOrigin(req, true)) return NextResponse.json({ error: 'Same-origin request required' }, { status: 403, headers });
  const origin = new URL(providerOrigin(req));
  if (origin.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)) {
    return NextResponse.json({ error: 'HTTPS is required to save API keys' }, { status: 400, headers });
  }
  const localVault = isLocalVaultEnabledForHttp(req);
  if (!localVault && !credentialKey()) return NextResponse.json({ error: 'Secure key storage is not configured by the site administrator' }, { status: 503, headers });
  if (!req.headers.get('content-type')?.startsWith('application/json')) {
    return NextResponse.json({ error: 'JSON request required' }, { status: 415, headers });
  }
  try {
    const reader = req.body?.getReader();
    const chunks: Uint8Array[] = []; let size = 0;
    if (reader) while (true) {
      const { value, done } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > 8192) { await reader.cancel(); return NextResponse.json({ error: 'Settings request too large' }, { status: 413, headers }); }
      chunks.push(value);
    }
    const raw = Buffer.concat(chunks).toString();
    let patch: unknown;
    try { patch = JSON.parse(raw); }
    catch { return NextResponse.json({ error: 'Settings body must be valid JSON' }, { status: 400, headers }); }
    const cookieConfig = openProviders(req.cookies.get(PROVIDER_COOKIE)?.value);
    if (localVault) {
      let vaultConfig: UserProviderConfig;
      try {
        vaultConfig = await patchVaultCredentials(patch);
      } catch (error) {
        if (isVaultValidationError(error)) throw error;
        return NextResponse.json({ error: 'Credential vault is unavailable' }, { status: 503, headers });
      }
      let effectiveCookieConfig = cookieConfig;
      let cookieUpdated = false;
      if (credentialKey()) {
        try {
          const candidate = validateAndPatchProviderConfig(cookieConfig, patch);
          if (Buffer.byteLength(JSON.stringify(candidate)) <= MAX_COOKIE_JSON_BYTES) {
            effectiveCookieConfig = candidate;
            cookieUpdated = true;
          }
        } catch {
          // Drop stale cookie entries for fields that were updated in the vault so old
          // cookie values never shadow the newly persisted vault credentials.
          if (patch && typeof patch === 'object' && !Array.isArray(patch)) {
            const pruned: UserProviderConfig = { ...cookieConfig };
            for (const key of Object.keys(patch as Record<string, unknown>)) {
              delete pruned[key as keyof UserProviderConfig];
            }
            effectiveCookieConfig = pruned;
            cookieUpdated = true;
          }
        }
      }
      const response = NextResponse.json(
        statusPayload(effectiveCookieConfig, vaultConfig, true),
        { headers }
      );
      if (cookieUpdated) {
        response.cookies.set(PROVIDER_COOKIE, sealProviders(effectiveCookieConfig), cookieOptions);
      }
      return response;
    }
    const config = patchProviders(cookieConfig, patch);
    const response = NextResponse.json(statusPayload(config, {}, false), { headers });
    response.cookies.set(PROVIDER_COOKIE, sealProviders(config), cookieOptions);
    return response;
  } catch (error) {
    const message = error instanceof Error && error.message ? error.message : 'Invalid settings payload';
    return NextResponse.json({ error: message }, { status: 400, headers });
  }
}

export async function DELETE(req: NextRequest) {
  if (!sameOrigin(req, true)) return NextResponse.json({ error: 'Same-origin request required' }, { status: 403, headers });
  const localVault = isLocalVaultEnabledForHttp(req);
  if (localVault) {
    try {
      await clearVaultCredentials();
    } catch {
      return NextResponse.json({ error: 'Credential vault is unavailable' }, { status: 503, headers });
    }
  }
  const response = NextResponse.json(statusPayload({}, {}, localVault), { headers });
  response.cookies.set(PROVIDER_COOKIE, '', { ...cookieOptions, maxAge: 0 });
  return response;
}
