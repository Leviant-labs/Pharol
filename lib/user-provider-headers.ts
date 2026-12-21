import { getUserConfigFields } from './providers/manifest';
import type { UserProviderConfig } from './search-types';

export const USER_PROVIDER_HEADER_MAP: Array<[keyof UserProviderConfig, string]> =
  getUserConfigFields().map((spec) => [spec.userConfigField, spec.headerName]);

export function buildUserProviderHeaders(
  config?: UserProviderConfig | null
): Record<string, string> {
  if (!config) return {};
  const headers: Record<string, string> = {};
  for (const [field, headerName] of USER_PROVIDER_HEADER_MAP) {
    const val = config[field];
    if (typeof val === 'string' && val.trim()) {
      headers[headerName] = val.trim();
    }
  }
  return headers;
}

export function extractUserProviderConfig(headers: Headers): UserProviderConfig {
  const config: UserProviderConfig = {};
  for (const [field, headerName] of USER_PROVIDER_HEADER_MAP) {
    const val = headers.get(headerName);
    if (typeof val === 'string' && val.trim()) {
      config[field] = val.trim();
    }
  }
  return config;
}
