import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

interface StatCachedJson {
  mtimeMs: number;
  size: number;
  data: unknown;
}

interface GNewsMemoizedEntries {
  mtimeMs: number;
  size: number;
  entries: Map<string, GNewsUrlCacheEntry>;
}

interface GlobalStorageState {
  statCache: Map<string, StatCachedJson>;
  writeQueues: Map<string, Promise<unknown>>;
  gnewsEntriesCache: Map<string, GNewsMemoizedEntries>;
}

const STORAGE_GLOBAL_KEY = '__pharolStorageState__';

function getStorageState(): GlobalStorageState {
  const g = globalThis as typeof globalThis & { [STORAGE_GLOBAL_KEY]?: GlobalStorageState };
  if (!g[STORAGE_GLOBAL_KEY]) {
    g[STORAGE_GLOBAL_KEY] = {
      statCache: new Map<string, StatCachedJson>(),
      writeQueues: new Map<string, Promise<unknown>>(),
      gnewsEntriesCache: new Map<string, GNewsMemoizedEntries>(),
    };
  } else if (!g[STORAGE_GLOBAL_KEY].gnewsEntriesCache) {
    g[STORAGE_GLOBAL_KEY].gnewsEntriesCache = new Map<string, GNewsMemoizedEntries>();
  }
  return g[STORAGE_GLOBAL_KEY];
}

export function clearStorageStatCache(filePath?: string): void {
  const { statCache, gnewsEntriesCache } = getStorageState();
  if (filePath) {
    const resolved = path.resolve(filePath);
    statCache.delete(resolved);
    gnewsEntriesCache.delete(resolved);
  } else {
    statCache.clear();
    gnewsEntriesCache.clear();
  }
}

export function resolveDataDir(): string {
  const override = process.env.PHAROL_DATA_DIR?.trim();
  return override || path.join(os.homedir(), '.pharol');
}

export function resolveConfigPath(): string {
  const override = process.env.PHAROL_CONFIG_PATH?.trim();
  return override || path.join(resolveDataDir(), 'config.json');
}

export function resolveGNewsCachePath(): string {
  return path.join(resolveDataDir(), 'gnews-url-cache.json');
}

/**
 * Reads a JSON file with `(mtimeMs, size)` stat caching. Returns `null` when missing or
 * when disk JSON is malformed so callers can fall back safely without throwing HTTP 500.
 */
export async function readJsonWithMtime<T>(
  filePath: string
): Promise<{ data: T; fromStatCache: boolean } | null> {
  const resolved = path.resolve(filePath);
  const { statCache } = getStorageState();

  let stats: fs.Stats;
  try {
    stats = await fs.promises.stat(resolved);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') {
      statCache.delete(resolved);
      return null;
    }
    throw err;
  }

  const cached = statCache.get(resolved);
  if (cached && cached.mtimeMs === stats.mtimeMs && cached.size === stats.size) {
    return { data: cached.data as T, fromStatCache: true };
  }

  try {
    const raw = await fs.promises.readFile(resolved, 'utf8');
    const parsed = JSON.parse(raw) as T;
    statCache.set(resolved, {
      mtimeMs: stats.mtimeMs,
      size: stats.size,
      data: parsed,
    });
    return { data: parsed, fromStatCache: false };
  } catch {
    statCache.delete(resolved);
    return null;
  }
}

const WINDOWS_RETRY_DELAYS_MS = [25, 50, 100];

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function renameWithWindowsRetry(tempPath: string, targetPath: string): Promise<void> {
  let attempt = 0;
  for (;;) {
    try {
      await fs.promises.rename(tempPath, targetPath);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      const retryable = code === 'EPERM' || code === 'EBUSY' || code === 'EACCES';
      if (!retryable || attempt >= WINDOWS_RETRY_DELAYS_MS.length) {
        throw err;
      }
      await delay(WINDOWS_RETRY_DELAYS_MS[attempt]);
      attempt++;
    }
  }
}

function enqueuePathWrite<T>(resolvedPath: string, task: () => Promise<T>): Promise<T> {
  const { writeQueues } = getStorageState();
  const prev = writeQueues.get(resolvedPath) ?? Promise.resolve();
  const next = prev.then(task, task);
  const cleanupPromise = next.then(
    () => {
      if (writeQueues.get(resolvedPath) === cleanupPromise) {
        writeQueues.delete(resolvedPath);
      }
    },
    () => {
      if (writeQueues.get(resolvedPath) === cleanupPromise) {
        writeQueues.delete(resolvedPath);
      }
    }
  );
  writeQueues.set(resolvedPath, cleanupPromise);
  return next;
}

/**
 * Serializes per-path JSON writes via an in-process queue and performs an atomic
 * temp-file write + `sync()` + `close()` before `rename()` with Windows retry backoff.
 */
export async function writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
  const resolved = path.resolve(filePath);
  const { statCache } = getStorageState();

  return enqueuePathWrite(resolved, async () => {
    const dir = path.dirname(resolved);
    await fs.promises.mkdir(dir, { recursive: true, mode: 0o700 });

    const rand = crypto.randomBytes(6).toString('hex');
    const tempPath = `${resolved}.${process.pid}.${rand}.tmp`;
    const serialized = `${JSON.stringify(data, null, 2)}\n`;

    let handle: fs.promises.FileHandle | null = null;
    try {
      handle = await fs.promises.open(tempPath, 'w', 0o600);
      await handle.writeFile(serialized, 'utf8');
      await handle.sync();
      await handle.close();
      handle = null;

      await renameWithWindowsRetry(tempPath, resolved);

      try {
        const stats = await fs.promises.stat(resolved);
        statCache.set(resolved, {
          mtimeMs: stats.mtimeMs,
          size: stats.size,
          data,
        });
      } catch {
        statCache.delete(resolved);
      }
    } finally {
      if (handle) {
        try {
          await handle.close();
        } catch {
          // Ignore close failure during cleanup
        }
      }
      try {
        await fs.promises.unlink(tempPath);
      } catch {
        // Ignore ENOENT once rename succeeded
      }
    }
  });
}

export interface GNewsUrlCacheEntry {
  url: string;
  updatedAt: number;
}

interface PersistedGNewsCacheFile {
  version: 1;
  entries: Record<string, GNewsUrlCacheEntry>;
}

const MAX_GNEWS_CACHE_ENTRIES = 5_000;

function sanitizeGNewsEntries(raw: unknown): Map<string, GNewsUrlCacheEntry> {
  const map = new Map<string, GNewsUrlCacheEntry>();
  if (!raw || typeof raw !== 'object') return map;
  const entries = (raw as { entries?: unknown }).entries;
  if (!entries || typeof entries !== 'object') return map;

  for (const [token, val] of Object.entries(entries as Record<string, unknown>)) {
    if (!token || !val || typeof val !== 'object') continue;
    const url = (val as { url?: unknown }).url;
    const updatedAt = (val as { updatedAt?: unknown }).updatedAt;
    if (typeof url === 'string' && url.startsWith('http') && typeof updatedAt === 'number') {
      map.set(token, { url, updatedAt });
    }
  }
  return map;
}

function trimGNewsLru(map: Map<string, GNewsUrlCacheEntry>, maxEntries: number): void {
  if (map.size <= maxEntries) return;
  const sorted = Array.from(map.entries()).sort((a, b) => b[1].updatedAt - a[1].updatedAt);
  map.clear();
  for (const [token, entry] of sorted.slice(0, maxEntries)) {
    map.set(token, entry);
  }
}

/**
 * Persistent bounded LRU store (`<= 5,000` tokens) mapping Google News article tokens
 * to decoded publisher URLs in `PHAROL_DATA_DIR/gnews-url-cache.json`.
 */
export class GNewsUrlCache {
  private readonly maxEntries: number;
  private readonly customPath?: string;

  constructor(options: { filePath?: string; maxEntries?: number } = {}) {
    this.customPath = options.filePath;
    this.maxEntries = options.maxEntries ?? MAX_GNEWS_CACHE_ENTRIES;
  }

  private getFilePath(): string {
    return this.customPath ?? resolveGNewsCachePath();
  }

  async getMany(tokens: readonly string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (tokens.length === 0) return out;

    const resolved = path.resolve(this.getFilePath());
    const { statCache, gnewsEntriesCache } = getStorageState();

    let stats: fs.Stats;
    try {
      stats = await fs.promises.stat(resolved);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'ENOENT') {
        statCache.delete(resolved);
        gnewsEntriesCache.delete(resolved);
      }
      return out;
    }

    let memo = gnewsEntriesCache.get(resolved);
    if (!memo || memo.mtimeMs !== stats.mtimeMs || memo.size !== stats.size) {
      const loaded = await readJsonWithMtime<PersistedGNewsCacheFile>(resolved);
      if (!loaded) {
        gnewsEntriesCache.delete(resolved);
        return out;
      }
      const freshStats = statCache.get(resolved);
      memo = {
        mtimeMs: freshStats?.mtimeMs ?? stats.mtimeMs,
        size: freshStats?.size ?? stats.size,
        entries: sanitizeGNewsEntries(loaded.data),
      };
      gnewsEntriesCache.set(resolved, memo);
    }

    for (const token of tokens) {
      const hit = memo.entries.get(token);
      if (hit) out.set(token, hit.url);
    }
    return out;
  }

  async get(token: string): Promise<string | null> {
    const map = await this.getMany([token]);
    return map.get(token) ?? null;
  }

  /**
   * Merges new resolved mappings with on-disk state and performs one atomic write.
   */
  async setMany(entries: Record<string, string>, nowMs: number = Date.now()): Promise<void> {
    const validPairs = Object.entries(entries).filter(
      ([token, url]) => Boolean(token) && typeof url === 'string' && url.startsWith('http')
    );
    if (validPairs.length === 0) return;

    const targetPath = path.resolve(this.getFilePath());
    const { statCache, gnewsEntriesCache } = getStorageState();
    clearStorageStatCache(targetPath);
    const loaded = await readJsonWithMtime<PersistedGNewsCacheFile>(targetPath);
    const merged = sanitizeGNewsEntries(loaded?.data);

    for (const [token, url] of validPairs) {
      merged.set(token, { url, updatedAt: nowMs });
    }

    trimGNewsLru(merged, this.maxEntries);

    const serialized: PersistedGNewsCacheFile = {
      version: 1,
      entries: Object.fromEntries(merged.entries()),
    };
    await writeJsonAtomic(targetPath, serialized);

    const freshStats = statCache.get(targetPath);
    if (freshStats) {
      gnewsEntriesCache.set(targetPath, {
        mtimeMs: freshStats.mtimeMs,
        size: freshStats.size,
        entries: merged,
      });
    } else {
      gnewsEntriesCache.delete(targetPath);
    }
  }
}
