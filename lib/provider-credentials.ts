import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { extractUserProviderConfig, USER_PROVIDER_HEADER_MAP } from './user-provider-headers';
import { readOperatorProviders, type ProviderContext } from './provider-config';
import {
  getCredentialStoreMode,
  readVaultCredentialsSync,
  validateAndPatchProviderConfig,
} from './search/credentials-store';
import type { UserProviderConfig } from './search-types';

export const PROVIDER_COOKIE =
  process.env.NODE_ENV === 'production' ? '__Host-pharol-providers' : 'pharol-providers';
export const CREDENTIAL_TTL_SECONDS = 8 * 60 * 60;
const AAD = Buffer.from('pharol-provider-credentials-v1');

export interface PatchProvidersOptions {
  ignoreUnknown?: boolean;
}

export interface OriginCheckOptions {
  requireLoopbackFallback?: boolean;
}

const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export function credentialKey(): Buffer | null {
  const value = process.env.PHAROL_CREDENTIAL_SECRET;
  return value && /^[a-f0-9]{64}$/i.test(value) ? Buffer.from(value, 'hex') : null;
}

export function providerStatus(config: UserProviderConfig) {
  return Object.fromEntries(
    USER_PROVIDER_HEADER_MAP.map(([field]) => [field, Boolean(config[field])])
  );
}

export function patchProviders(
  current: UserProviderConfig,
  patch: unknown,
  options: PatchProvidersOptions = {}
): UserProviderConfig {
  return validateAndPatchProviderConfig(current, patch, {
    ignoreUnknown: options.ignoreUnknown,
    maxBytes: 2500,
  });
}

const LOOPBACK_CLIENT_IPS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

function extractHostname(hostHeader: string): string {
  const trimmed = hostHeader.trim().toLowerCase();
  if (trimmed.startsWith('[')) {
    const closeIdx = trimmed.indexOf(']');
    return closeIdx > 0 ? trimmed.slice(0, closeIdx + 1) : trimmed;
  }
  const colonIdx = trimmed.indexOf(':');
  return colonIdx > 0 ? trimmed.slice(0, colonIdx) : trimmed;
}

export function hasProxyForwardingHeaders(req: Request): boolean {
  // Always treat explicit reverse-proxy identity headers as proxied.
  for (const name of ['forwarded', 'cf-connecting-ip']) {
    const value = req.headers.get(name);
    if (value !== null && value.trim().length > 0) {
      return true;
    }
  }

  // Next.js itself attaches loopback x-forwarded-for / x-forwarded-host on local requests.
  // Only treat them as external proxy forwarding when they carry a non-loopback address/host.
  const xff = req.headers.get('x-forwarded-for');
  if (xff !== null && xff.trim().length > 0) {
    const hops = xff
      .split(',')
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean);
    if (hops.some((ip) => !LOOPBACK_CLIENT_IPS.has(ip))) {
      return true;
    }
  }

  const xfh = req.headers.get('x-forwarded-host');
  if (xfh !== null && xfh.trim().length > 0) {
    const hosts = xfh
      .split(',')
      .map((entry) => extractHostname(entry))
      .filter(Boolean);
    if (hosts.some((host) => !LOOPBACK_HOSTNAMES.has(host))) {
      return true;
    }
  }

  return false;
}

export function isLocalVaultEnabledForHttp(req: Request): boolean {
  const mode = getCredentialStoreMode();
  if (mode === 'cookie-only') return false;
  if (mode === 'local') return sameOrigin(req);
  return (
    !process.env.PHAROL_ORIGIN &&
    sameOrigin(req, false, { requireLoopbackFallback: true }) &&
    !hasProxyForwardingHeaders(req)
  );
}

export function sealProviders(config: UserProviderConfig, now = Date.now()): string {
  const key = credentialKey();
  if (!key) throw new Error('Secure key storage is not configured on this server');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(AAD);
  const text = JSON.stringify({ v: 1, expires: now + CREDENTIAL_TTL_SECONDS * 1000, config });
  const ciphertext = Buffer.concat([cipher.update(text), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64url');
}

export function openProviders(value: string | undefined, now = Date.now()): UserProviderConfig {
  const key = credentialKey();
  if (!key || !value || value.length > 3800) return {};
  try {
    const bytes = Buffer.from(value, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
    decipher.setAAD(AAD);
    decipher.setAuthTag(bytes.subarray(12, 28));
    const data = JSON.parse(
      Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString()
    );
    if (data.v !== 1 || !Number.isFinite(data.expires) || data.expires <= now) return {};
    return patchProviders({}, data.config, { ignoreUnknown: true });
  } catch {
    return {};
  }
}

export function providerOrigin(req: Request, options?: OriginCheckOptions): string {
  if (process.env.PHAROL_ORIGIN) return new URL(process.env.PHAROL_ORIGIN).origin;
  const url = new URL(req.url);
  // Next standalone may use its bind address in req.url. Host is the browser's
  // destination authority; cross-origin browser code cannot override it.
  url.host = req.headers.get('host') || url.host;
  if (options?.requireLoopbackFallback && !LOOPBACK_HOSTNAMES.has(url.hostname.toLowerCase())) {
    throw new Error('Non-loopback Host blocked when PHAROL_ORIGIN is unset');
  }
  return url.origin;
}

export function sameOrigin(
  req: Request,
  requireOrigin = false,
  options?: OriginCheckOptions
): boolean {
  const origin = req.headers.get('origin');
  const site = req.headers.get('sec-fetch-site');
  if (site && !['same-origin', 'none'].includes(site)) return false;
  let expected: string;
  try {
    expected = providerOrigin(req, options);
  } catch {
    return false;
  }
  return origin ? origin === expected : !requireOrigin;
}

export function requestProviders(req: Request): UserProviderConfig {
  const value = req.headers
    .get('cookie')
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${PROVIDER_COOKIE}=`))
    ?.slice(PROVIDER_COOKIE.length + 1);
  // Browser cookies are accepted only on same-origin requests. External MCP clients
  // can supply their own explicit provider headers without receiving browser keys.
  const cookieConfig = sameOrigin(req) ? openProviders(value) : {};
  if (isLocalVaultEnabledForHttp(req)) {
    return {
      ...readVaultCredentialsSync(),
      ...cookieConfig,
      ...extractUserProviderConfig(req.headers),
    };
  }
  return { ...cookieConfig, ...extractUserProviderConfig(req.headers) };
}

export function requestProviderContext(req: Request): ProviderContext {
  return {
    userConfig: requestProviders(req),
    providerDefaults: readOperatorProviders(process.env),
  };
}
