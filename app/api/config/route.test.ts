import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { GET, PUT, DELETE } from './route';
import { DEFAULT_SEARCH_PROFILE } from '@/lib/search/profile-schema';
import { resetSearchProfile } from '@/lib/search/profile';
import { clearSearchCache, recordCooldown } from '@/lib/server-cache';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pharol-config-route-test-'));
const prevDataDir = process.env.PHAROL_DATA_DIR;
const prevConfigPath = process.env.PHAROL_CONFIG_PATH;
const prevOrigin = process.env.PHAROL_ORIGIN;

process.env.PHAROL_DATA_DIR = tmpDir;
process.env.PHAROL_CONFIG_PATH = path.join(tmpDir, 'config.json');
delete process.env.PHAROL_ORIGIN;

after(() => {
  if (prevDataDir === undefined) delete process.env.PHAROL_DATA_DIR;
  else process.env.PHAROL_DATA_DIR = prevDataDir;
  if (prevConfigPath === undefined) delete process.env.PHAROL_CONFIG_PATH;
  else process.env.PHAROL_CONFIG_PATH = prevConfigPath;
  if (prevOrigin === undefined) delete process.env.PHAROL_ORIGIN;
  else process.env.PHAROL_ORIGIN = prevOrigin;
  clearSearchCache();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

beforeEach(async () => {
  clearSearchCache();
  await resetSearchProfile();
});

const loopbackOrigin = 'http://127.0.0.1:3000';

describe('/api/config route', () => {
  it('GET returns profile, defaults, no-store headers, and redacted liveCooldowns on loopback', async () => {
    recordCooldown('tavily', 'keyed', 60_000, { apiKey: 'tvly-secret-do-not-leak' });
    const req = new NextRequest(`${loopbackOrigin}/api/config`, {
      method: 'GET',
      headers: { Host: '127.0.0.1:3000', Origin: loopbackOrigin },
    });
    const res = await GET(req);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('cache-control') || '', /private,\s*no-store/i);

    const bodyText = await res.text();
    assert.ok(!bodyText.includes('tvly-secret-do-not-leak'));
    const data = JSON.parse(bodyText);
    assert.equal(data.displayPath, '~/.pharol/config.json');
    assert.equal(data.profile.version, 1);
    assert.equal(data.defaults.fusion.method, 'rrf');
    assert.ok(Array.isArray(data.liveCooldowns));
    assert.ok(
      data.liveCooldowns.some(
        (cd: { providerId: string; tier: string }) =>
          cd.providerId === 'tavily' && cd.tier === 'keyed'
      )
    );
  });

  it('rejects non-loopback and cross-origin requests with 403', async () => {
    const nonLoopbackGet = new NextRequest('https://evil.example/api/config', {
      method: 'GET',
      headers: { Host: 'evil.example' },
    });
    assert.equal((await GET(nonLoopbackGet)).status, 403);

    const crossOriginPut = new NextRequest(`${loopbackOrigin}/api/config`, {
      method: 'PUT',
      headers: {
        Host: '127.0.0.1:3000',
        Origin: 'https://attacker.example',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ profile: DEFAULT_SEARCH_PROFILE }),
    });
    assert.equal((await PUT(crossOriginPut)).status, 403);

    const missingOriginDelete = new NextRequest(`${loopbackOrigin}/api/config`, {
      method: 'DELETE',
      headers: { Host: '127.0.0.1:3000' },
    });
    assert.equal((await DELETE(missingOriginDelete)).status, 403);
  });

  it('PUT enforces 415 content-type, 413 64KB cap, 400 validation/SSRF, and persists valid saves', async () => {
    const nonJson = new NextRequest(`${loopbackOrigin}/api/config`, {
      method: 'PUT',
      headers: {
        Host: '127.0.0.1:3000',
        Origin: loopbackOrigin,
        'Content-Type': 'text/plain',
      },
      body: 'not json',
    });
    assert.equal((await PUT(nonJson)).status, 415);

    const huge = new NextRequest(`${loopbackOrigin}/api/config`, {
      method: 'PUT',
      headers: {
        Host: '127.0.0.1:3000',
        Origin: loopbackOrigin,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ pad: 'a'.repeat(70 * 1024) }),
    });
    assert.equal((await PUT(huge)).status, 413);

    const ssrfProfile = structuredClone(DEFAULT_SEARCH_PROFILE);
    ssrfProfile.news.customFeeds = [
      { name: 'Private SSRF', url: 'http://127.0.0.1:8080/rss.xml', enabled: true },
    ];
    const ssrfReq = new NextRequest(`${loopbackOrigin}/api/config`, {
      method: 'PUT',
      headers: {
        Host: '127.0.0.1:3000',
        Origin: loopbackOrigin,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ profile: ssrfProfile }),
    });
    assert.equal((await PUT(ssrfReq)).status, 400);

    const unknownEngineProfile = structuredClone(DEFAULT_SEARCH_PROFILE);
    unknownEngineProfile.categories.all.activeEngines = ['nonexistent-engine'];
    const badEngReq = new NextRequest(`${loopbackOrigin}/api/config`, {
      method: 'PUT',
      headers: {
        Host: '127.0.0.1:3000',
        Origin: loopbackOrigin,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ profile: unknownEngineProfile }),
    });
    assert.equal((await PUT(badEngReq)).status, 400);

    const validProfile = structuredClone(DEFAULT_SEARCH_PROFILE);
    validProfile.fusion.method = 'consensus';
    validProfile.news.region = 'pt-PT';
    validProfile.news.customFeeds = [
      { name: 'Public Wire', url: 'https://feeds.example.org/world.xml?lang=pt', enabled: true },
    ];
    const validReq = new NextRequest(`${loopbackOrigin}/api/config`, {
      method: 'PUT',
      headers: {
        Host: '127.0.0.1:3000',
        Origin: loopbackOrigin,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ profile: validProfile }),
    });
    const savedRes = await PUT(validReq);
    assert.equal(savedRes.status, 200);
    const savedJson = await savedRes.json();
    assert.equal(savedJson.profile.fusion.method, 'consensus');
    assert.equal(savedJson.profile.news.region, 'pt-PT');

    const resetReq = new NextRequest(`${loopbackOrigin}/api/config`, {
      method: 'DELETE',
      headers: {
        Host: '127.0.0.1:3000',
        Origin: loopbackOrigin,
      },
    });
    const resetRes = await DELETE(resetReq);
    assert.equal(resetRes.status, 200);
    const resetJson = await resetRes.json();
    assert.equal(resetJson.profile.fusion.method, 'rrf');
    assert.equal(resetJson.profile.news.customFeeds.length, 0);
  });
});
