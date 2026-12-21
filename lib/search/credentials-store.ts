import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readOperatorProviders } from '../provider-config';
import { getEnvKeyMap, getUserConfigFields } from '../providers/manifest';
import { sanitizeTrustedBaseUrl } from '../search-engine';
import type { UserProviderConfig } from '../search-types';
import { clearStorageStatCache, resolveDataDir, writeJsonAtomic } from './storage';

export type CredentialStoreMode = 'auto' | 'local' | 'cookie-only';

export const VAULT_MAX_BYTES = 16384;

const VAULT_AAD = Buffer.from('pharol-credential-vault-v1');
const LOCK_STALE_MS = 10_000;
const LOCK_TIMEOUT_MS = 5_000;

type EnvLike = Readonly<Record<string, string | undefined>>;

interface VaultEnvelope {
  v: 1;
  alg: 'aes-256-gcm';
  iv: string;
  tag: string;
  data: string;
}

export function getCredentialStoreMode(
  env: EnvLike = process.env
): CredentialStoreMode {
  const raw = env.PHAROL_CREDENTIAL_STORE_MODE?.trim().toLowerCase();
  return raw === 'local' || raw === 'cookie-only' ? raw : 'auto';
}

function resolveDataDirFrom(env: EnvLike): string {
  if (env === process.env) return resolveDataDir();
  const override = env.PHAROL_DATA_DIR?.trim();
  return override || path.join(os.homedir(), '.pharol');
}

function resolveCredentialsPathFrom(env: EnvLike): string {
  const override = env.PHAROL_CREDENTIALS_PATH?.trim();
  return override || path.join(resolveDataDirFrom(env), 'credentials.enc');
}

export function resolveCredentialsPath(): string {
  return process.env.PHAROL_CREDENTIALS_PATH?.trim() || path.join(resolveDataDir(), 'credentials.enc');
}

export function resolveVaultKeyPath(): string {
  return path.join(path.dirname(resolveCredentialsPath()), '.vault.key');
}

function resolveVaultKeyPathFrom(env: EnvLike): string {
  return path.join(path.dirname(resolveCredentialsPathFrom(env)), '.vault.key');
}

export function validateAndPatchProviderConfig(
  current: UserProviderConfig,
  patch: unknown,
  options?: { ignoreUnknown?: boolean; maxBytes?: number }
): UserProviderConfig {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new Error('Expected a provider settings object');
  }
  const knownFields = new Set<string>(
    getUserConfigFields().map((spec) => spec.userConfigField)
  );
  const next: UserProviderConfig = { ...current };
  for (const [field, value] of Object.entries(patch)) {
    if (!knownFields.has(field)) {
      if (options?.ignoreUnknown) continue;
      throw new Error(`Unknown provider setting: ${field}`);
    }
    const name = field as keyof UserProviderConfig;
    if (value === null) {
      delete next[name];
      continue;
    }
    if (typeof value !== 'string' || !/^[\x21-\x7e]{1,512}$/.test(value.trim())) {
      throw new Error(
        `Invalid value for ${field}: keys must contain 1–512 printable characters without spaces`
      );
    }
    if (name === 'openDeepWikiUrl') {
      const url = sanitizeTrustedBaseUrl(value.trim());
      if (!url) {
        throw new Error(`${field} must be a trusted HTTPS URL or local HTTP endpoint`);
      }
      next[name] = url;
    } else {
      next[name] = value.trim();
    }
  }
  const maxBytes = options?.maxBytes ?? 2500;
  if (Buffer.byteLength(JSON.stringify(next)) > maxBytes) {
    throw new Error('Combined provider settings are too large');
  }
  return next;
}

function hkdfVaultKey(secret: string): Buffer {
  return Buffer.from(
    crypto.hkdfSync(
      'sha256',
      Buffer.from(secret, 'hex'),
      'pharol-vault-v1',
      'credentials-aes-256-gcm',
      32
    ) as ArrayBuffer
  );
}

function envSecretHex(env: EnvLike): string | null {
  const secret = env.PHAROL_CREDENTIAL_SECRET?.trim();
  return secret && /^[a-f0-9]{64}$/i.test(secret) ? secret : null;
}

function readKeyFileHex(keyPath: string): string | null {
  try {
    const raw = fs.readFileSync(keyPath, 'utf8').trim();
    return /^[a-f0-9]{64}$/i.test(raw) ? raw : null;
  } catch {
    return null;
  }
}

function getVaultKeyForRead(env: EnvLike): Buffer | null {
  const secret = envSecretHex(env);
  if (secret) return hkdfVaultKey(secret);
  const keyPath = resolveVaultKeyPathFrom(env);
  if (!fs.existsSync(keyPath)) return null;
  const hex = readKeyFileHex(keyPath);
  return hex ? Buffer.from(hex, 'hex') : null;
}

function getOrCreateVaultKeyForWrite(env: EnvLike): Buffer {
  const secret = envSecretHex(env);
  if (secret) return hkdfVaultKey(secret);

  const keyPath = resolveVaultKeyPathFrom(env);
  if (fs.existsSync(keyPath)) {
    const existing = readKeyFileHex(keyPath);
    if (!existing) throw new Error('Credential vault key file is invalid');
    return Buffer.from(existing, 'hex');
  }

  fs.mkdirSync(path.dirname(keyPath), { recursive: true, mode: 0o700 });
  const generated = crypto.randomBytes(32).toString('hex');
  let fd: number;
  try {
    fd = fs.openSync(keyPath, 'wx', 0o600);
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'EEXIST') {
      const existing = readKeyFileHex(keyPath);
      if (!existing) throw new Error('Credential vault key file is invalid');
      return Buffer.from(existing, 'hex');
    }
    throw err;
  }
  try {
    fs.writeFileSync(fd, `${generated}\n`, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  return Buffer.from(generated, 'hex');
}

function sealVaultConfig(config: UserProviderConfig, env: EnvLike): VaultEnvelope {
  const key = getOrCreateVaultKeyForWrite(env);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(VAULT_AAD);
  const data = Buffer.concat([
    cipher.update(JSON.stringify(config), 'utf8'),
    cipher.final(),
  ]);
  return {
    v: 1,
    alg: 'aes-256-gcm',
    iv: iv.toString('base64url'),
    tag: cipher.getAuthTag().toString('base64url'),
    data: data.toString('base64url'),
  };
}

function readVaultCredentialsFromEnv(env: EnvLike): UserProviderConfig {
  const credPath = resolveCredentialsPathFrom(env);
  let raw: string;
  try {
    raw = fs.readFileSync(credPath, 'utf8');
  } catch {
    return {};
  }
  try {
    const envelope = JSON.parse(raw) as Partial<VaultEnvelope>;
    if (
      !envelope ||
      typeof envelope !== 'object' ||
      envelope.v !== 1 ||
      envelope.alg !== 'aes-256-gcm' ||
      typeof envelope.iv !== 'string' ||
      typeof envelope.tag !== 'string' ||
      typeof envelope.data !== 'string'
    ) {
      return {};
    }
    const key = getVaultKeyForRead(env);
    if (!key) return {};
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(envelope.iv, 'base64url')
    );
    decipher.setAAD(VAULT_AAD);
    decipher.setAuthTag(Buffer.from(envelope.tag, 'base64url'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(envelope.data, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
    const parsed: unknown = JSON.parse(plain);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return validateAndPatchProviderConfig({}, parsed, {
      ignoreUnknown: true,
      maxBytes: VAULT_MAX_BYTES,
    });
  } catch {
    return {};
  }
}

export function readVaultCredentialsSync(): UserProviderConfig {
  return readVaultCredentialsFromEnv(process.env);
}

export async function readVaultCredentials(): Promise<UserProviderConfig> {
  // Read directly from disk and decrypt fresh; never serve decrypted
  // secrets from the shared JSON stat cache.
  return readVaultCredentialsFromEnv(process.env);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withVaultLock<T>(credPath: string, task: () => Promise<T>): Promise<T> {
  const lockPath = `${credPath}.lock`;
  await fs.promises.mkdir(path.dirname(credPath), { recursive: true, mode: 0o700 });
  const deadline = Date.now() + LOCK_TIMEOUT_MS;
  let handle: fs.promises.FileHandle | null = null;
  for (;;) {
    try {
      handle = await fs.promises.open(lockPath, 'wx');
      break;
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== 'EEXIST') throw err;
      try {
        const stats = await fs.promises.stat(lockPath);
        if (Date.now() - stats.mtimeMs > LOCK_STALE_MS) {
          await fs.promises.unlink(lockPath).catch(() => undefined);
          continue;
        }
      } catch {
        // Lock was released between the failed open and the stat; retry.
      }
      if (Date.now() >= deadline) {
        throw new Error('Timed out waiting for the credential vault lock');
      }
      await delay(20);
    }
  }
  try {
    return await task();
  } finally {
    try {
      await handle?.close();
    } catch {
      // Ignore close failures while releasing the lock.
    }
    try {
      await fs.promises.unlink(lockPath);
    } catch {
      // Ignore ENOENT when the lock is already gone.
    }
  }
}

export async function patchVaultCredentials(patch: unknown): Promise<UserProviderConfig> {
  const credPath = resolveCredentialsPath();
  return withVaultLock(credPath, async () => {
    const current = readVaultCredentialsFromEnv(process.env);
    const next = validateAndPatchProviderConfig(current, patch, {
      maxBytes: VAULT_MAX_BYTES,
    });
    const envelope = sealVaultConfig(next, process.env);
    await writeJsonAtomic(credPath, envelope);
    return next;
  });
}

export async function clearVaultCredentials(): Promise<void> {
  const credPath = resolveCredentialsPath();
  await withVaultLock(credPath, async () => {
    try {
      await fs.promises.unlink(credPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') throw err;
    }
    clearStorageStatCache(credPath);
  });
}

function mergedEnvForVault(env: EnvLike): EnvLike {
  return env === process.env ? process.env : { ...process.env, ...env };
}

export async function getVaultCredentialStatus(
  env?: EnvLike
): Promise<{
  configured: Record<string, boolean>;
  sources: Record<string, 'vault' | 'env' | 'none'>;
  vaultPath: string;
  usedBytes: number;
  maxBytes: number;
}> {
  const overlayEnv: EnvLike = env ?? process.env;
  const vaultConfig = env
    ? readVaultCredentialsFromEnv(mergedEnvForVault(env))
    : await readVaultCredentials();
  const effective: UserProviderConfig = { ...vaultConfig };
  const sources: Record<string, 'vault' | 'env' | 'none'> = {};
  const envKeyMap = getEnvKeyMap();

  for (const spec of getUserConfigFields()) {
    const field = spec.userConfigField;
    const envVar = envKeyMap[field];
    if (envVar && Object.hasOwn(overlayEnv, envVar)) {
      const trimmed = overlayEnv[envVar]?.trim() ?? '';
      if (trimmed) {
        effective[field] = trimmed;
        sources[field] = 'env';
      } else {
        delete effective[field];
        sources[field] = 'none';
      }
    } else {
      sources[field] = vaultConfig[field] ? 'vault' : 'none';
    }
  }

  const configured: Record<string, boolean> = {};
  for (const spec of getUserConfigFields()) {
    const field = spec.userConfigField;
    configured[field] = Boolean(effective[field]);
  }

  return {
    configured,
    sources,
    vaultPath: resolveCredentialsPathFrom(mergedEnvForVault(overlayEnv)),
    usedBytes: Buffer.byteLength(JSON.stringify(vaultConfig)),
    maxBytes: VAULT_MAX_BYTES,
  };
}

export function resolveCliProviderDefaults(
  env: EnvLike = process.env
): UserProviderConfig {
  if (getCredentialStoreMode(env) === 'cookie-only') {
    return readOperatorProviders(env);
  }
  const config: UserProviderConfig = {
    ...readVaultCredentialsFromEnv(mergedEnvForVault(env)),
  };
  for (const [field, envVar] of Object.entries(getEnvKeyMap())) {
    if (!Object.hasOwn(env, envVar)) continue;
    const name = field as keyof UserProviderConfig;
    const trimmed = env[envVar]?.trim() ?? '';
    if (trimmed) {
      config[name] = trimmed;
    } else {
      delete config[name];
    }
  }
  return config;
}
