import { getEnvKeyMap } from '../providers/manifest';
import type { UserProviderConfig } from '../search-types';

export function redactSecrets(
  text: string,
  secrets: Iterable<string | undefined | null>
): string {
  const distinct = new Set<string>();
  for (const secret of secrets) {
    const trimmed = secret?.trim() ?? '';
    if (trimmed.length >= 6) distinct.add(trimmed);
  }
  const sorted = [...distinct].sort((a, b) => b.length - a.length);
  let result = text;
  for (const secret of sorted) {
    result = result.split(secret).join('[REDACTED]');
  }
  return result;
}

export function collectActiveSecretValues(
  env: Readonly<Record<string, string | undefined>>,
  extraConfig?: UserProviderConfig
): string[] {
  const values: string[] = [];
  const push = (value: string | undefined | null) => {
    const trimmed = value?.trim() ?? '';
    if (trimmed) values.push(trimmed);
  };
  for (const envVar of Object.values(getEnvKeyMap())) {
    push(env[envVar]);
  }
  if (extraConfig) {
    for (const value of Object.values(extraConfig)) push(value);
  }
  push(env.PHAROL_CREDENTIAL_SECRET);
  return values;
}
