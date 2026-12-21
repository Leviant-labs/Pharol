import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  clearAllLocalData,
  getSavedBookmarks,
  purgeLegacyEngineStorage,
  saveLocalHistoryItem,
  toggleSaveBookmark,
} from './local-storage';

class MemoryStorage implements Storage {
  private store = new Map<string, string>();
  get length(): number {
    return this.store.size;
  }
  clear(): void {
    this.store.clear();
  }
  getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key)! : null;
  }
  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
  setItem(key: string, value: string): void {
    this.store.set(key, String(value));
  }
}

const origWindow = (globalThis as Record<string, unknown>).window;
const origLocalStorage = (globalThis as Record<string, unknown>).localStorage;
const mockStorage = new MemoryStorage();

(globalThis as Record<string, unknown>).window = globalThis;
(globalThis as Record<string, unknown>).localStorage = mockStorage;

after(() => {
  if (origWindow === undefined) delete (globalThis as Record<string, unknown>).window;
  else (globalThis as Record<string, unknown>).window = origWindow;
  if (origLocalStorage === undefined) delete (globalThis as Record<string, unknown>).localStorage;
  else (globalThis as Record<string, unknown>).localStorage = origLocalStorage;
});

beforeEach(() => {
  mockStorage.clear();
});

describe('local-storage legacy engine retirement', () => {
  it('purgeLegacyEngineStorage deletes legacy active-engine keys while preserving bookmarks', () => {
    mockStorage.setItem('searx_active_engines', JSON.stringify(['google', 'bing']));
    mockStorage.setItem('searx_active_engines_v', '4');
    toggleSaveBookmark({
      title: 'Saved Doc',
      url: 'https://example.org/doc',
      snippet: 'Important reference',
      category: 'code',
    });

    purgeLegacyEngineStorage();

    assert.equal(mockStorage.getItem('searx_active_engines'), null);
    assert.equal(mockStorage.getItem('searx_active_engines_v'), null);
    assert.equal(getSavedBookmarks().length, 1);
  });

  it('clearAllLocalData purges history, bookmarks, provider keys, and legacy engine storage', () => {
    mockStorage.setItem('searx_active_engines', JSON.stringify(['duckduckgo']));
    mockStorage.setItem('searx_active_engines_v', '4');
    mockStorage.setItem('pharol_user_provider_config', '{"openAlexApiKey":"legacy"}');
    saveLocalHistoryItem('quantum optics', 'science', 10);

    clearAllLocalData();

    assert.equal(mockStorage.getItem('searx_active_engines'), null);
    assert.equal(mockStorage.getItem('searx_active_engines_v'), null);
    assert.equal(mockStorage.getItem('pharol_user_provider_config'), null);
    assert.equal(mockStorage.getItem('searx_local_history'), null);
  });
});
