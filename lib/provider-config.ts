import { getEnvKeyMap } from './providers/manifest';
import type { UserProviderConfig } from './search-types';

const ENV_KEYS = getEnvKeyMap() as Readonly<Record<string, string>>;
const envFields = Object.keys(ENV_KEYS) as Array<keyof UserProviderConfig>;
const providerFields = [...envFields, 'openDeepWikiUrl'] as const;

export interface ProviderContext {
  userConfig?: UserProviderConfig;
  providerDefaults?: UserProviderConfig;
}

/** Read operator settings at the entry point, not inside a service or provider. */
export function readOperatorProviders(
  env: Readonly<Record<string, string | undefined>>
): UserProviderConfig {
  const config: UserProviderConfig = {};
  for (const field of envFields) {
    const envVar = ENV_KEYS[field];
    const value = envVar ? env[envVar]?.trim() : undefined;
    if (value) config[field] = value;
  }
  return config;
}

/** Omit unset keys so providers can opt into their existing keyless mode. */
export function resolveProviderConfig({
  userConfig,
  providerDefaults,
}: ProviderContext = {}): UserProviderConfig {
  const config: UserProviderConfig = {};
  for (const field of providerFields) {
    const value = userConfig?.[field]?.trim() || providerDefaults?.[field]?.trim();
    if (value) config[field] = value;
  }
  return config;
}
