import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, hkdfSync, createDecipheriv } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { DELETE, GET, PATCH } from '../../app/api/providers/route';
import { getEnvKeyMap } from '../providers/manifest';
import { hasProxyForwardingHeaders, isLocalVaultEnabledForHttp } from '../provider-credentials';
import {
  VAULT_MAX_BYTES,
  clearVaultCredentials,
  getCredentialStoreMode,
  getVaultCredentialStatus,
  patchVaultCredentials,
  readVaultCredentials,
  readVaultCredentialsSync,
  resolveCliProviderDefaults,
  resolveCredentialsPath,
  resolveVaultKeyPath,
  validateAndPatchProviderConfig,
} from './credentials-store';
import { collectActiveSecretValues, redactSecrets } from './redact';

const MANAGED_ENV_KEYS = [
  'PHAROL_DATA_DIR',
  'PHAROL_CREDENTIALS_PATH',
  'PHAROL_CREDENTIAL_SECRET',
  'PHAROL_CREDENTIAL_STORE_MODE',
  'PHAROL_ORIGIN',
  ...new Set(Object.values(getEnvKeyMap())),
];

async function withTempVault<T>(
  options: { secret?: string; mode?: string } = {},
  fn: (ctx: { dir: string; credPath: string; keyPath: string }) => Promise<T>
): Promise<T> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pharol-vault-test-'));
  const credPath = path.join(dir, 'credentials.enc');
  const keyPath = path.join(dir, '.vault.key');
  const prev = new Map<string, string | undefined>();
  for (const key of MANAGED_ENV_KEYS) {
    prev.set(key, process.env[key]);
    delete process.env[key];
  }
  process.env.PHAROL_DATA_DIR = dir;
  process.env.PHAROL_CREDENTIALS_PATH = credPath;
  if (options.secret) process.env.PHAROL_CREDENTIAL_SECRET = options.secret;
  if (options.mode) process.env.PHAROL_CREDENTIAL_STORE_MODE = options.mode;
  try {
    assert.equal(resolveCredentialsPath(), credPath);
    assert.equal(resolveVaultKeyPath(), keyPath);
    return await fn({ dir, credPath, keyPath });
  } finally {
    for (const [key, value] of prev) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function loopbackRequest(method = 'GET', body?: unknown, extraHeaders: Record<string, string> = {}) {
  return new NextRequest('http://127.0.0.1:3210/api/providers', {
    method,
    headers: {
      Host: '127.0.0.1:3210',
      Origin: 'http://127.0.0.1:3210',
      'Content-Type': 'application/json',
      ...extraHeaders,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

test('vault encrypt/decrypt roundtrip stores only the sealed envelope and reads never create a key', async () => {
  await withTempVault({}, async ({ credPath, keyPath }) => {
    assert.deepEqual(readVaultCredentialsSync(), {});
    assert.equal(fs.existsSync(keyPath), false);
    assert.equal(fs.existsSync(credPath), false);

    const saved = await patchVaultCredentials({
      openAlexApiKey: 'vault-openalex-secret',
      keenableApiKey: 'vault-keenable-secret',
    });
    assert.deepEqual(saved, {
      openAlexApiKey: 'vault-openalex-secret',
      keenableApiKey: 'vault-keenable-secret',
    });

    const raw = fs.readFileSync(credPath, 'utf8');
    assert.ok(!raw.includes('vault-openalex-secret'));
    assert.ok(!raw.includes('vault-keenable-secret'));
    const envelope = JSON.parse(raw) as Record<string, unknown>;
    assert.equal(envelope.v, 1);
    assert.equal(envelope.alg, 'aes-256-gcm');
    for (const part of ['iv', 'tag', 'data']) {
      assert.match(String(envelope[part]), /^[A-Za-z0-9_-]+$/);
    }
    assert.match(fs.readFileSync(keyPath, 'utf8').trim(), /^[a-f0-9]{64}$/i);

    assert.deepEqual(readVaultCredentialsSync(), saved);
    assert.deepEqual(await readVaultCredentials(), saved);

    const afterDelete = await patchVaultCredentials({ keenableApiKey: null });
    assert.deepEqual(afterDelete, { openAlexApiKey: 'vault-openalex-secret' });
    assert.deepEqual(await readVaultCredentials(), afterDelete);
  });
});

test('concurrent vault patches create one key file and keep every field', async () => {
  await withTempVault({}, async ({ keyPath }) => {
    const results = await Promise.all([
      patchVaultCredentials({ exaApiKey: 'exa-concurrent-key' }),
      patchVaultCredentials({ tavilyApiKey: 'tavily-concurrent-key' }),
      patchVaultCredentials({ coreApiKey: 'core-concurrent-key' }),
    ]);
    assert.equal(results.length, 3);
    assert.match(fs.readFileSync(keyPath, 'utf8').trim(), /^[a-f0-9]{64}$/i);
    assert.deepEqual(await readVaultCredentials(), {
      exaApiKey: 'exa-concurrent-key',
      tavilyApiKey: 'tavily-concurrent-key',
      coreApiKey: 'core-concurrent-key',
    });
  });
});

test('PHAROL_CREDENTIAL_SECRET derives the vault key with HKDF and creates no key file', async () => {
  const secret = randomBytes(32).toString('hex');
  await withTempVault({ secret }, async ({ credPath, keyPath }) => {
    await patchVaultCredentials({ openAlexApiKey: 'hkdf-openalex-key' });
    assert.equal(fs.existsSync(keyPath), false);
    assert.deepEqual(await readVaultCredentials(), { openAlexApiKey: 'hkdf-openalex-key' });

    const envelope = JSON.parse(fs.readFileSync(credPath, 'utf8')) as {
      iv: string;
      tag: string;
      data: string;
    };
    const derived = Buffer.from(
      hkdfSync(
        'sha256',
        Buffer.from(secret, 'hex'),
        'pharol-vault-v1',
        'credentials-aes-256-gcm',
        32
      ) as ArrayBuffer
    );
    const decipher = createDecipheriv('aes-256-gcm', derived, Buffer.from(envelope.iv, 'base64url'));
    decipher.setAAD(Buffer.from('pharol-credential-vault-v1'));
    decipher.setAuthTag(Buffer.from(envelope.tag, 'base64url'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(envelope.data, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
    assert.deepEqual(JSON.parse(plain), { openAlexApiKey: 'hkdf-openalex-key' });

    process.env.PHAROL_CREDENTIAL_SECRET = randomBytes(32).toString('hex');
    assert.deepEqual(readVaultCredentialsSync(), {});

    process.env.PHAROL_CREDENTIAL_SECRET = secret;
    assert.deepEqual(readVaultCredentialsSync(), { openAlexApiKey: 'hkdf-openalex-key' });
  });
});

test('validateAndPatchProviderConfig enforces fields, values, trusted URLs and the 2500-byte default cap', async () => {
  assert.equal(VAULT_MAX_BYTES, 16384);
  assert.ok(VAULT_MAX_BYTES > 2500);
  assert.throws(() => validateAndPatchProviderConfig({}, null), /Expected a provider settings object/);
  assert.throws(() => validateAndPatchProviderConfig({}, []), /Expected a provider settings object/);
  assert.throws(() => validateAndPatchProviderConfig({}, { bogusKey: 'value' }), /Unknown provider setting: bogusKey/);
  assert.deepEqual(
    validateAndPatchProviderConfig({}, { bogusKey: 'value', exaApiKey: 'exa-key-123' }, { ignoreUnknown: true }),
    { exaApiKey: 'exa-key-123' }
  );
  assert.throws(() => validateAndPatchProviderConfig({}, { exaApiKey: 'has space' }), /Invalid value for exaApiKey/);
  assert.throws(
    () => validateAndPatchProviderConfig({}, { openDeepWikiUrl: 'http://evil.example.com' }),
    /must be a trusted HTTPS URL/
  );
  assert.deepEqual(
    validateAndPatchProviderConfig({}, { openDeepWikiUrl: 'https://deepwiki.example.com/' }),
    { openDeepWikiUrl: 'https://deepwiki.example.com' }
  );
  assert.deepEqual(
    validateAndPatchProviderConfig({ exaApiKey: 'old-key', coreApiKey: 'keep-key' }, { exaApiKey: null }),
    { coreApiKey: 'keep-key' }
  );

  const largePatch: Record<string, string> = {};
  for (const field of ['exaApiKey', 'tavilyApiKey', 'firecrawlApiKey', 'parallelApiKey', 'keenableApiKey', 'tinyfishApiKey']) {
    largePatch[field] = `${field}-${'a'.repeat(440)}`;
  }
  assert.ok(Buffer.byteLength(JSON.stringify(largePatch)) > 2500);
  assert.throws(() => validateAndPatchProviderConfig({}, largePatch), /Combined provider settings are too large/);
  const vaultSized = validateAndPatchProviderConfig({}, largePatch, { maxBytes: VAULT_MAX_BYTES });
  assert.ok(Buffer.byteLength(JSON.stringify(vaultSized)) > 2500);

  await withTempVault({}, async () => {
    const saved = await patchVaultCredentials(largePatch);
    assert.deepEqual(saved, largePatch);
    const readBack = await readVaultCredentials();
    assert.ok(Buffer.byteLength(JSON.stringify(readBack)) > 2500);
    assert.ok(Buffer.byteLength(JSON.stringify(readBack)) <= VAULT_MAX_BYTES);
  });
});

test('credential store modes and proxy forwarding headers gate the HTTP vault', async () => {
  assert.equal(getCredentialStoreMode({}), 'auto');
  assert.equal(getCredentialStoreMode({ PHAROL_CREDENTIAL_STORE_MODE: ' LOCAL ' }), 'local');
  assert.equal(getCredentialStoreMode({ PHAROL_CREDENTIAL_STORE_MODE: 'cookie-only' }), 'cookie-only');
  assert.equal(getCredentialStoreMode({ PHAROL_CREDENTIAL_STORE_MODE: 'bogus' }), 'auto');

  await withTempVault({}, async () => {
    assert.equal(isLocalVaultEnabledForHttp(loopbackRequest()), true);
    for (const header of ['x-forwarded-host', 'x-forwarded-for', 'forwarded', 'cf-connecting-ip']) {
      const proxied = loopbackRequest('GET', undefined, { [header]: '203.0.113.7' });
      assert.equal(hasProxyForwardingHeaders(proxied), true, header);
      assert.equal(isLocalVaultEnabledForHttp(proxied), false, header);
    }
    assert.equal(hasProxyForwardingHeaders(loopbackRequest()), false);

    const hosted = new NextRequest('https://pharol.example/api/providers', {
      headers: { Host: 'pharol.example', Origin: 'https://pharol.example' },
    });
    assert.equal(isLocalVaultEnabledForHttp(hosted), false);

    process.env.PHAROL_ORIGIN = 'https://pharol.example';
    assert.equal(isLocalVaultEnabledForHttp(loopbackRequest()), false);
    delete process.env.PHAROL_ORIGIN;

    process.env.PHAROL_CREDENTIAL_STORE_MODE = 'local';
    assert.equal(isLocalVaultEnabledForHttp(hosted), true);
    assert.equal(isLocalVaultEnabledForHttp(loopbackRequest()), true);

    process.env.PHAROL_CREDENTIAL_STORE_MODE = 'cookie-only';
    assert.equal(isLocalVaultEnabledForHttp(loopbackRequest()), false);
    assert.equal(isLocalVaultEnabledForHttp(hosted), false);
  });
});

test('loopback PATCH /api/providers without a credential secret is shared with CLI defaults', async () => {
  await withTempVault({}, async ({ credPath }) => {
    const patchResponse = await PATCH(
      loopbackRequest('PATCH', { openAlexApiKey: 'loopback-vault-key' })
    );
    assert.equal(patchResponse.status, 200);
    const patchBody = await patchResponse.json();
    assert.equal(patchBody.configured.openAlexApiKey, true);
    assert.equal(patchBody.vaultActive, true);
    assert.equal(patchBody.sources.openAlexApiKey, 'vault');
    assert.equal(patchBody.vaultMaxBytes, VAULT_MAX_BYTES);
    assert.equal(patchBody.storageAvailable, true);
    assert.equal(patchResponse.headers.get('set-cookie'), null);

    const statusResponse = await GET(loopbackRequest());
    assert.equal(statusResponse.status, 200);
    const statusBody = await statusResponse.json();
    assert.equal(statusBody.configured.openAlexApiKey, true);
    assert.equal(statusBody.vaultActive, true);
    assert.equal(statusBody.sources.openAlexApiKey, 'vault');
    assert.ok(!JSON.stringify(statusBody).includes('loopback-vault-key'));

    assert.equal(resolveCliProviderDefaults().openAlexApiKey, 'loopback-vault-key');
    assert.equal(resolveCliProviderDefaults({}).openAlexApiKey, 'loopback-vault-key');

    const status = await getVaultCredentialStatus();
    assert.equal(status.vaultPath, credPath);
    assert.equal(status.sources.openAlexApiKey, 'vault');
    assert.equal(status.configured.openAlexApiKey, true);
    assert.equal(status.maxBytes, VAULT_MAX_BYTES);
    assert.ok(status.usedBytes > 10);
  });
});

test('loopback DELETE clears the vault so deleted keys never resurrect in CLI defaults', async () => {
  await withTempVault({}, async ({ credPath }) => {
    const patchResponse = await PATCH(loopbackRequest('PATCH', { exaApiKey: 'delete-me-key' }));
    assert.equal(patchResponse.status, 200);
    assert.equal(resolveCliProviderDefaults().exaApiKey, 'delete-me-key');

    const deleteResponse = await DELETE(loopbackRequest('DELETE'));
    assert.equal(deleteResponse.status, 200);
    assert.match(deleteResponse.headers.get('set-cookie') ?? '', /Max-Age=0/i);
    const deleteBody = await deleteResponse.json();
    assert.equal(deleteBody.configured.exaApiKey, false);
    assert.equal(deleteBody.vaultUsedBytes, 2);

    assert.equal(fs.existsSync(credPath), false);
    assert.deepEqual(readVaultCredentialsSync(), {});
    assert.equal(resolveCliProviderDefaults().exaApiKey, undefined);

    const statusBody = await (await GET(loopbackRequest())).json();
    assert.equal(statusBody.configured.exaApiKey, false);
    assert.equal(statusBody.sources.exaApiKey, 'none');

    await clearVaultCredentials();
    assert.deepEqual(await readVaultCredentials(), {});
  });
});

test('explicit empty env vars delete vault fields for CLI defaults and cookie-only ignores the vault', async () => {
  await withTempVault({}, async () => {
    await patchVaultCredentials({
      keenableApiKey: 'vault-keenable-key',
      exaApiKey: 'vault-exa-key',
    });

    const emptied = resolveCliProviderDefaults({ KEENABLE_API_KEY: '' });
    assert.equal(emptied.keenableApiKey, undefined);
    assert.equal(emptied.exaApiKey, 'vault-exa-key');

    const overridden = resolveCliProviderDefaults({ KEENABLE_API_KEY: 'env-keenable-key' });
    assert.equal(overridden.keenableApiKey, 'env-keenable-key');
    assert.equal(overridden.exaApiKey, 'vault-exa-key');

    assert.equal(resolveCliProviderDefaults({}).keenableApiKey, 'vault-keenable-key');

    const status = await getVaultCredentialStatus({ KEENABLE_API_KEY: '', EXA_API_KEY: 'env-exa-key' });
    assert.equal(status.sources.keenableApiKey, 'none');
    assert.equal(status.configured.keenableApiKey, false);
    assert.equal(status.sources.exaApiKey, 'env');
    assert.equal(status.configured.exaApiKey, true);

    assert.deepEqual(
      resolveCliProviderDefaults({ PHAROL_CREDENTIAL_STORE_MODE: 'cookie-only', EXA_API_KEY: 'env-exa-key' }),
      { exaApiKey: 'env-exa-key' }
    );
  });
});

test('redactSecrets replaces longest secrets first and collectActiveSecretValues gathers env, config and vault secret', () => {
  assert.equal(
    redactSecrets('a=secret123456 b=secret a=secret123456', ['secret', ' secret123456 ', '', null, undefined, 'short']),
    'a=[REDACTED] b=[REDACTED] a=[REDACTED]'
  );
  const env: Record<string, string | undefined> = {
    EXA_API_KEY: ' exa-secret-123 ',
    KEENABLE_API_KEY: '',
    OPENALEX_API_KEY: 'openalex-secret-456',
    PHAROL_CREDENTIAL_SECRET: 'credential-secret-789',
  };
  const collected = collectActiveSecretValues(env, {
    tavilyApiKey: 'tavily-secret-000',
    coreApiKey: '   ',
  });
  assert.ok(collected.includes('exa-secret-123'));
  assert.ok(collected.includes('openalex-secret-456'));
  assert.ok(collected.includes('tavily-secret-000'));
  assert.ok(collected.includes('credential-secret-789'));
  assert.ok(!collected.includes(''));

  const line = 'exa=exa-secret-123 tavily=tavily-secret-000 word=ordinary';
  const redacted = redactSecrets(line, collectActiveSecretValues(env, { tavilyApiKey: 'tavily-secret-000' }));
  assert.equal(redacted, 'exa=[REDACTED] tavily=[REDACTED] word=ordinary');
});

test('a tampered vault envelope fails closed to an empty config', async () => {
  await withTempVault({}, async ({ credPath }) => {
    await patchVaultCredentials({ exaApiKey: 'tamper-proof-key' });
    const envelope = JSON.parse(fs.readFileSync(credPath, 'utf8')) as { tag: string };
    const tampered = envelope.tag.startsWith('A')
      ? `B${envelope.tag.slice(1)}`
      : `A${envelope.tag.slice(1)}`;
    fs.writeFileSync(credPath, JSON.stringify({ ...envelope, tag: tampered }), 'utf8');
    assert.deepEqual(readVaultCredentialsSync(), {});
    assert.deepEqual(resolveCliProviderDefaults({}), {});
  });
});
