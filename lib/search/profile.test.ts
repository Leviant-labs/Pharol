import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getCapabilitiesEnvMap, getEnvKeyMap, getUserConfigFields, isKnownProviderId } from '../providers/manifest';
import { loadSearchProfile, resetSearchProfile, saveSearchProfile } from './profile';
import {
  DEFAULT_SEARCH_PROFILE,
  ProfileValidationError,
  sanitizeProfileForRead,
  setProfilePath,
  validateProfileForWrite,
} from './profile-schema';
import {
  clearStorageStatCache,
  GNewsUrlCache,
  readJsonWithMtime,
  resolveConfigPath,
  resolveDataDir,
  writeJsonAtomic,
} from './storage';

function makeTempEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pharol-profile-test-'));
  const prevDataDir = process.env.PHAROL_DATA_DIR;
  const prevConfigPath = process.env.PHAROL_CONFIG_PATH;
  process.env.PHAROL_DATA_DIR = dir;
  process.env.PHAROL_CONFIG_PATH = path.join(dir, 'config.json');
  clearStorageStatCache();

  return {
    dir,
    cleanup() {
      clearStorageStatCache();
      if (prevDataDir === undefined) delete process.env.PHAROL_DATA_DIR;
      else process.env.PHAROL_DATA_DIR = prevDataDir;
      if (prevConfigPath === undefined) delete process.env.PHAROL_CONFIG_PATH;
      else process.env.PHAROL_CONFIG_PATH = prevConfigPath;
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

test('manifest deduplicates shared Jina key fields, preserves CORE, and excludes openDeepWikiUrl from ENV_KEYS', () => {
  assert.equal(isKnownProviderId('core'), true);
  assert.equal(isKnownProviderId('gitmcp'), true);
  assert.equal(isKnownProviderId('internet-archive'), true);

  const userFields = getUserConfigFields();
  const jinaEntries = userFields.filter((f) => f.userConfigField === 'jinaApiKey');
  assert.equal(jinaEntries.length, 1);

  const envMap = getEnvKeyMap();
  assert.equal(envMap.coreApiKey, 'CORE_API_KEY');
  assert.equal(envMap.jinaApiKey, 'JINA_API_KEY');
  assert.equal('openDeepWikiUrl' in envMap, false);

  const capMap = getCapabilitiesEnvMap();
  assert.equal(capMap.jina, 'JINA_API_KEY');
  assert.equal(capMap.core, 'CORE_API_KEY');
});

test('storage readJsonWithMtime uses stat cache, invalidates on write, and handles corrupt JSON', async () => {
  const env = makeTempEnv();
  try {
    const configPath = resolveConfigPath();
    assert.equal(await readJsonWithMtime(configPath), null);

    const saved = await saveSearchProfile({
      ...DEFAULT_SEARCH_PROFILE,
      fusion: { ...DEFAULT_SEARCH_PROFILE.fusion, method: 'consensus' },
    });
    assert.equal(saved.fusion.method, 'consensus');

    const firstRead = await readJsonWithMtime<{ fusion: { method: string } }>(configPath);
    assert.ok(firstRead);
    assert.equal(firstRead.fromStatCache, true); // populated on atomic write

    clearStorageStatCache(configPath);
    const coldRead = await readJsonWithMtime<{ fusion: { method: string } }>(configPath);
    assert.ok(coldRead);
    assert.equal(coldRead.fromStatCache, false);

    const warmRead = await readJsonWithMtime<{ fusion: { method: string } }>(configPath);
    assert.ok(warmRead);
    assert.equal(warmRead.fromStatCache, true);

    // Corrupt JSON on disk falls back safely without throwing
    fs.writeFileSync(configPath, '{broken json', 'utf8');
    clearStorageStatCache(configPath);
    const loadedFallback = await loadSearchProfile();
    assert.equal(loadedFallback.fusion.method, 'rrf');

    await resetSearchProfile();
    const afterReset = await loadSearchProfile();
    assert.equal(afterReset.fusion.method, 'rrf');
  } finally {
    env.cleanup();
  }
});

test('strict write validation vs permissive rollback read & setProfilePath coercion', () => {
  const dirtyRollback = {
    version: 1,
    unknownFutureTopKey: { foo: 'bar' },
    categories: {
      all: {
        activeEngines: ['wikipedia', 'duckduckgo', 'future-removed-engine'],
        aiPool: { tier1Chain: ['keenable', 'removed-ai'] },
      },
    },
    news: {
      customFeeds: [
        { name: 'Valid', url: 'https://feeds.example.com/rss?a=1', enabled: true },
        { name: 'SSRF', url: 'http://127.0.0.1/local.xml', enabled: true },
      ],
    },
  };

  const sanitized = sanitizeProfileForRead(dirtyRollback);
  assert.deepEqual(sanitized.categories.all.activeEngines, ['wikipedia', 'duckduckgo']);
  assert.deepEqual(sanitized.categories.all.aiPool?.tier1Chain, ['keenable']);
  assert.equal(sanitized.news.customFeeds.length, 1);

  assert.throws(() => validateProfileForWrite(dirtyRollback), ProfileValidationError);

  assert.throws(
    () =>
      validateProfileForWrite({
        ...DEFAULT_SEARCH_PROFILE,
        news: {
          ...DEFAULT_SEARCH_PROFILE.news,
          customFeeds: Array.from({ length: 26 }, (_, i) => ({
            name: `F${i}`,
            url: `https://feed${i}.example.com/rss.xml`,
            enabled: true,
          })),
        },
      }),
    /cannot exceed 25 feeds/
  );

  const p1 = setProfilePath(DEFAULT_SEARCH_PROFILE, 'fusion.method', 'weighted');
  assert.equal(p1.fusion.method, 'weighted');

  const p2 = setProfilePath(p1, 'categories.all.aiPool.tier1Chain', 'tavily,you');
  assert.deepEqual(p2.categories.all.aiPool?.tier1Chain, ['tavily', 'you']);

  const p3 = setProfilePath(p2, 'news.runOnEmptyQuery', 'true');
  assert.equal(p3.news.runOnEmptyQuery, true);

  assert.throws(
    () => setProfilePath(p3, 'categories.all.aiPool.tier1Chain', 'bogus-engine'),
    ProfileValidationError
  );
});

test('loadSearchProfile applies per-request overrides and GNewsUrlCache merges & evicts LRU', async () => {
  const env = makeTempEnv();
  try {
    assert.equal(resolveDataDir(), env.dir);

    const profile = await loadSearchProfile(
      {
        profile: 'zero-ai',
        fusion: 'recency',
        engines: ['duckduckgo', 'wikipedia'],
      },
      'all'
    );
    assert.equal(profile.categories.all.aiPool?.slots, 0);
    assert.equal(profile.categories.images.aiPool?.slots, 0);
    assert.equal(profile.fusion.method, 'recency');
    assert.deepEqual(profile.categories.all.activeEngines, ['duckduckgo', 'wikipedia']);

    // GNewsUrlCache merge + bounded 3-entry LRU
    const cache = new GNewsUrlCache({ maxEntries: 3 });
    await cache.setMany({ tok1: 'https://pub.example.com/1', tok2: 'https://pub.example.com/2' }, 1000);
    await cache.setMany({ tok3: 'https://pub.example.com/3', tok4: 'https://pub.example.com/4' }, 2000);

    const hits = await cache.getMany(['tok1', 'tok2', 'tok3', 'tok4']);
    assert.equal(hits.size, 3);
    assert.equal(hits.has('tok4'), true);

    // Concurrent atomic writes do not throw EPERM or drop final write
    await Promise.all([
      writeJsonAtomic(path.join(env.dir, 'concurrent.json'), { step: 1 }),
      writeJsonAtomic(path.join(env.dir, 'concurrent.json'), { step: 2 }),
      writeJsonAtomic(path.join(env.dir, 'concurrent.json'), { step: 3 }),
    ]);
    clearStorageStatCache();
    const finalDoc = await readJsonWithMtime<{ step: number }>(path.join(env.dir, 'concurrent.json'));
    assert.equal(finalDoc?.data.step, 3);
  } finally {
    env.cleanup();
  }
});
