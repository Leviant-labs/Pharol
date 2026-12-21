import type { SearchCategory } from '../search-types';
import {
  applyPolicyOverrides,
  cloneSearchProfile,
  DEFAULT_SEARCH_PROFILE,
  PROFILE_PRESETS,
  sanitizeProfileForRead,
  validateProfileForWrite,
  type ProfilePresetName,
  type SearchPolicyOverrides,
  type SearchProfile,
} from './profile-schema';
import {
  clearStorageStatCache,
  readJsonWithMtime,
  resolveConfigPath,
  writeJsonAtomic,
} from './storage';

/**
 * Loads the persisted `SearchProfile` from `resolveConfigPath()` (falling back safely to
 * `DEFAULT_SEARCH_PROFILE`), optionally applying per-request overrides or preset/file overlays.
 */
export async function loadSearchProfile(
  overrides?: SearchPolicyOverrides,
  category?: SearchCategory
): Promise<SearchProfile> {
  const configPath = resolveConfigPath();
  let base = cloneSearchProfile(DEFAULT_SEARCH_PROFILE);

  if (overrides?.profile) {
    const candidate = overrides.profile.trim();
    if (Object.hasOwn(PROFILE_PRESETS, candidate)) {
      base = cloneSearchProfile(PROFILE_PRESETS[candidate as ProfilePresetName]);
    } else {
      const loadedOverlay = await readJsonWithMtime<unknown>(candidate);
      if (loadedOverlay) {
        base = sanitizeProfileForRead(loadedOverlay.data);
      }
    }
  } else {
    const loadedDisk = await readJsonWithMtime<unknown>(configPath);
    if (loadedDisk) {
      base = sanitizeProfileForRead(loadedDisk.data);
    }
  }

  return applyPolicyOverrides(base, overrides, category);
}

/**
 * Validates and atomically writes `rawProfile` to `resolveConfigPath()`.
 */
export async function saveSearchProfile(rawProfile: unknown): Promise<SearchProfile> {
  const validated = validateProfileForWrite(rawProfile);
  await writeJsonAtomic(resolveConfigPath(), validated);
  return validated;
}

/**
 * Resets `resolveConfigPath()` to `DEFAULT_SEARCH_PROFILE`.
 */
export async function resetSearchProfile(): Promise<SearchProfile> {
  const fresh = cloneSearchProfile(DEFAULT_SEARCH_PROFILE);
  const configPath = resolveConfigPath();
  clearStorageStatCache(configPath);
  await writeJsonAtomic(configPath, fresh);
  return fresh;
}
