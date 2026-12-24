#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { parseArgs } from 'node:util';
import {
  getUserConfigFields,
  isKnownProviderId,
} from './providers/manifest';
import {
  EXECUTION_STRATEGIES,
  FUSION_METHODS,
  isValidEngineOrWireId,
  PROFILE_PRESETS,
  ProfileValidationError,
  setProfilePath,
  validateProfileForWrite,
} from './search/profile-schema';
import type {
  ExecutionStrategy,
  FusionMethod,
  SearchPolicyOverrides,
} from './search/profile-schema';
import {
  clearVaultCredentials,
  getVaultCredentialStatus,
  patchVaultCredentials,
  readVaultCredentials,
  readVaultCredentialsSync,
  resolveCliProviderDefaults,
} from './search/credentials-store';
import { collectActiveSecretValues, redactSecrets } from './search/redact';
import { validateFeedUrl } from './search/url-utils';
import type {
  NewsAccessFilter,
  SearchCategory,
  SearchRegion,
  TimeRange,
  UserProviderConfig,
} from './search-types';

const categories = ['all', 'images', 'videos', 'news', 'code', 'science'] as const satisfies readonly SearchCategory[];
const regions = ['auto', 'global', 'pt-PT', 'pt-BR', 'en-US', 'en-GB', 'es-ES', 'fr-FR', 'de-DE'] as const satisfies readonly SearchRegion[];
const timeRanges = ['all', 'day', 'week', 'month', 'year'] as const satisfies readonly TimeRange[];
const newsTopics = ['TOP', 'TECHNOLOGY', 'SCIENCE', 'BUSINESS'] as const;
const newsAccessModes = ['free', 'open-wire', 'all'] as const satisfies readonly NewsAccessFilter[];
const readFormats = ['text', 'markdown', 'json'] as const;
const paperActions = ['search', 'get', 'fulltext', 'citing', 'referenced', 'status'] as const;
const configSubcommands = ['show', 'set', 'edit', 'export', 'import', 'reset'] as const;
const keysSubcommands = ['list', 'set', 'remove', 'clear', 'import-env'] as const;
const pluginSubcommands = ['install', 'print-config'] as const;
const pluginClients = ['antigravity', 'claude', 'opencode', 'cursor', 'dsh'] as const;

type ConfigSubcommand = (typeof configSubcommands)[number];
type KeysSubcommand = (typeof keysSubcommands)[number];
type PluginSubcommand = (typeof pluginSubcommands)[number];
type PluginClient = (typeof pluginClients)[number];
type PaperAction = (typeof paperActions)[number];
type ReadFormat = (typeof readFormats)[number];
type NewsTopic = (typeof newsTopics)[number];

let verboseEnabled = false;

function readCliVersion(): string {
  const candidates = [
    path.resolve(__dirname, '../package.json'),
    path.resolve(__dirname, '../packages/cli/package.json'),
  ];
  for (const filePath of candidates) {
    try {
      const pkg = JSON.parse(fs.readFileSync(filePath, 'utf8')) as { version?: unknown };
      if (typeof pkg.version === 'string' && pkg.version.trim()) {
        return pkg.version.trim();
      }
    } catch {
      // try next candidate
    }
  }
  return '0.2.0';
}

const help = `Usage: pharol search [options] [query]
       pharol read [--format text|markdown|json] [--max-chars <n>] [--offset <n>] [--meta] [--json] <url>
       pharol paper <search|get|fulltext|citing|referenced|status> [options] [arg]
       pharol keys <list|set|remove|clear|import-env> [args]
       pharol config <show|set|edit|export|import|reset> [args]
       pharol plugin <install|print-config> [antigravity|claude|opencode|cursor|dsh] [--npx] [--target <dir>]
       pharol ui [--port <n>] [--host <host>] [--dir <path>] [--dev] [--rebuild] [--update] [--no-open] [--dry-run] [--json]
       pharol mcp

Common options:
  --json                 Print one JSON response
  --verbose              Print redacted diagnostic errors to stderr
  -v, --version          Print CLI version
  -h, --help             Show this help

Search options:
  --category <name>      ${categories.join(', ')} (default: all)
  --region <name>        ${regions.join(', ')} (default: auto; inline in:<region> overrides)
  --time-range <range>   ${timeRanges.join(', ')} (default: all; inline from:<window> overrides)
  --engines <ids>        Comma-separated engine or wire IDs, e.g. duckduckgo,marginalia
  --page <number>        Result page from 1 to 10 (default: 1)
  --limit <number>       Max results to display/return (1 to 25, default: 25)
  --fusion <method>      ${FUSION_METHODS.join(', ')}
  --strategy <mode>      ${EXECUTION_STRATEGIES.join(', ')} (scoped to category AI pool)
  --tier1 <ids>          Comma-separated Tier 1 provider IDs for category AI pool
  --topic <topic>        News topic: ${newsTopics.join(', ')}
  --access <mode>        News access filter: ${newsAccessModes.join(', ')}
  --no-ai                Disable AI providers for this search
  --profile <name|path>  balanced, zero-ai, max-recall, or path to valid profile JSON

  Inline query modifiers work in search strings:
    !news !gh !docs !deepwiki !pkg !so !hn !paper !arxiv !dataset !img !vid !wiki
    from:today|week|month|year|all   in:portugal|us|uk|...
    access:free|open-wire|all        topic:top|technology|science|business
    site:example.com   filetype:pdf  intitle:term   "exact phrase"   -exclude

Paper commands:
  paper search [--sources fast|fastest|all|ids] [--page 1..5] [--max-results 1..50] <query>
  paper get <doi-or-openalex-id>
  paper fulltext <doi-or-openalex-id>
  paper citing [--max-results 1..100] [--max-pages 1..5] <doi-or-openalex-id>
  paper referenced [--max-results 1..100] [--max-pages 1..5] <doi-or-openalex-id>
  paper status

Keys commands (shared encrypted engine vault ~/.pharol/credentials.enc):
  keys list [--json]               Show configured provider statuses & sources (no secrets)
  keys set <provider> [--stdin]    Save a key via stdin or hidden TTY prompt
  keys remove <provider>           Remove a key from the shared vault
  keys clear                       Remove all keys from the shared vault
  keys import-env                  Copy active provider env vars into the shared vault

Config commands (~/.pharol/config.json):
  config show            Print the active search profile as JSON
  config set <k> <v>     Set a dot-path field (e.g. fusion.method consensus)
  config edit            Open the profile in $VISUAL/$EDITOR and validate on save
  config export          Print the active profile JSON for backup or scripting
  config import <file>   Validate and save a profile JSON file
  config reset           Restore the default search profile

Plugin commands:
  plugin install [client] [--npx] [--target <dir>] [--json]
                         Install Antigravity bundle or stage the native dsh folder (default: ~/.dsh/pharol-plugin); other clients print MCP config
  plugin print-config [client] [--npx] [--json]
                         Print ready-to-paste MCP server JSON config (not for dsh bundles)

UI command:
  ui [--port <n>] [--host <host>] [--dir <path>] [--dev] [--rebuild] [--update] [--no-open] [--dry-run] [--json]
                         Launch the Pharol web UI (uses local checkout or bootstraps ~/.pharol/web)

MCP command:
  mcp                    Run the 4-tool Pharol MCP server over stdio (NDJSON)
`;

function choice<T extends string>(name: string, value: string, choices: readonly T[]): T {
  const match = choices.find((item) => item === value);
  if (match === undefined) throw new Error(`${name} must be one of: ${choices.join(', ')}`);
  return match;
}

function scrubError(message: string): string {
  let vault: UserProviderConfig | undefined;
  try {
    vault = readVaultCredentialsSync();
  } catch {
    vault = undefined;
  }
  return redactSecrets(message, collectActiveSecretValues(process.env, vault));
}

function parseIdList(flagName: string, raw: string | undefined): string[] | undefined {
  if (raw === undefined) return undefined;
  const ids = raw
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  if (ids.length === 0 || ids.some((id) => !/^[a-z\d][a-z\d-]*$/i.test(id))) {
    throw new Error(`${flagName} must be a comma-separated list of IDs`);
  }
  return Array.from(new Set(ids));
}

function resolveProviderConfigField(input: string): { field: keyof UserProviderConfig; label: string } {
  const raw = input.trim();
  const lower = raw.toLowerCase();
  const fields = getUserConfigFields();
  const match = fields.find(
    (spec) =>
      spec.userConfigField.toLowerCase() === lower ||
      spec.id.toLowerCase() === lower ||
      spec.label.toLowerCase() === lower ||
      (spec.envKey ? spec.envKey.toLowerCase() === lower : false)
  );
  if (!match) {
    const valid = fields.map((spec) => spec.id).join(', ');
    throw new Error(`Unknown provider "${raw}". Valid providers: ${valid}`);
  }
  return { field: match.userConfigField, label: match.label };
}

function parseSearch(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      json: { type: 'boolean' },
      verbose: { type: 'boolean' },
      category: { type: 'string', default: 'all' },
      region: { type: 'string', default: 'auto' },
      'time-range': { type: 'string', default: 'all' },
      engines: { type: 'string' },
      page: { type: 'string', default: '1' },
      limit: { type: 'string' },
      fusion: { type: 'string' },
      strategy: { type: 'string' },
      tier1: { type: 'string' },
      topic: { type: 'string' },
      access: { type: 'string' },
      'no-ai': { type: 'boolean' },
      profile: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.verbose) verboseEnabled = true;
  if (values.help) return;

  const category = choice('--category', values.category, categories);
  const rawQuery = positionals.join(' ').trim();
  const isNewsRequest = category === 'news' || /(?:^|\s)!news(?=\s|$)/i.test(rawQuery);
  if (!rawQuery && !isNewsRequest) throw new Error('a search query is required');
  if (!/^(?:[1-9]|10)$/.test(values.page)) throw new Error('--page must be an integer from 1 to 10');

  let limit: number | undefined;
  if (values.limit !== undefined) {
    const parsedLimit = Number(values.limit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 25) {
      throw new Error('--limit must be an integer from 1 to 25');
    }
    limit = parsedLimit;
  }

  const engines = parseIdList('--engines', values.engines);
  if (engines) {
    const unknownEngine = engines.find((id) => !isValidEngineOrWireId(id));
    if (unknownEngine) {
      throw new Error(`--engines contains unknown engine ID: ${unknownEngine}`);
    }
  }

  const policyOverrides: SearchPolicyOverrides = {};
  let hasOverrides = false;

  if (values.fusion !== undefined) {
    policyOverrides.fusion = choice('--fusion', values.fusion.trim().toLowerCase(), FUSION_METHODS) as FusionMethod;
    hasOverrides = true;
  }

  if (values.strategy !== undefined) {
    policyOverrides.strategy = choice(
      '--strategy',
      values.strategy.trim().toLowerCase(),
      EXECUTION_STRATEGIES
    ) as ExecutionStrategy;
    hasOverrides = true;
  }

  if (values.tier1 !== undefined) {
    const tier1 = parseIdList('--tier1', values.tier1);
    const unknown = tier1?.find((id) => !isKnownProviderId(id));
    if (!tier1 || unknown) {
      throw new Error(`--tier1 contains unknown provider ID: ${unknown ?? ''}`);
    }
    policyOverrides.tier1 = tier1;
    hasOverrides = true;
  }

  if (values['no-ai']) {
    policyOverrides.noAi = true;
    hasOverrides = true;
  }

  let profileFilePath: string | undefined;
  if (values.profile !== undefined) {
    const candidate = values.profile.trim();
    const presetKey = candidate.toLowerCase();
    if (!candidate) {
      throw new Error('--profile requires a preset name or JSON file path');
    }
    if (Object.hasOwn(PROFILE_PRESETS, presetKey)) {
      policyOverrides.profile = presetKey;
    } else {
      const resolved = path.resolve(candidate);
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
        throw new Error('--profile must be balanced, zero-ai, max-recall, or an existing JSON file');
      }
      profileFilePath = resolved;
      policyOverrides.profile = resolved;
    }
    hasOverrides = true;
  }

  const newsTopic =
    values.topic !== undefined
      ? (choice('--topic', values.topic.trim().toUpperCase(), newsTopics) as NewsTopic)
      : undefined;
  const newsAccess =
    values.access !== undefined
      ? (choice('--access', values.access.trim().toLowerCase(), newsAccessModes) as NewsAccessFilter)
      : undefined;

  return {
    json: values.json,
    limit,
    profileFilePath,
    ...(hasOverrides ? { policyOverrides } : {}),
    search: {
      rawQuery,
      category,
      region: choice('--region', values.region, regions),
      timeRange: choice('--time-range', values['time-range'], timeRanges),
      enginesParam: engines?.join(','),
      page: Number(values.page),
      newsTopic,
      newsAccess,
    },
  };
}

function parseRead(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      json: { type: 'boolean' },
      verbose: { type: 'boolean' },
      meta: { type: 'boolean' },
      format: { type: 'string' },
      'max-chars': { type: 'string' },
      offset: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.verbose) verboseEnabled = true;
  if (values.help) return;
  if (positionals.length !== 1) throw new Error('read requires exactly one URL');

  const url = positionals[0].trim();
  const message = 'read requires a public HTTP(S) URL without embedded credentials';
  if (!validateFeedUrl(url)) throw new Error(message);

  let maxChars: number | undefined;
  if (values['max-chars'] !== undefined) {
    const n = Number(values['max-chars']);
    if (!Number.isInteger(n) || n < 1 || n > 100_000) {
      throw new Error('--max-chars must be an integer from 1 to 100000');
    }
    maxChars = n;
  }

  let offset: number | undefined;
  if (values.offset !== undefined) {
    const n = Number(values.offset);
    if (!Number.isInteger(n) || n < 0) {
      throw new Error('--offset must be a non-negative integer');
    }
    offset = n;
  }

  const format: ReadFormat = values.json
    ? 'json'
    : values.format !== undefined
    ? choice('--format', values.format.trim().toLowerCase(), readFormats)
    : 'text';
  return { url, format, maxChars, offset, meta: Boolean(values.meta) };
}

function parsePlugin(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      json: { type: 'boolean' },
      verbose: { type: 'boolean' },
      npx: { type: 'boolean' },
      target: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.verbose) verboseEnabled = true;
  if (values.help) return;

  const [rawSub, rawClient, ...extra] = positionals;
  if (!rawSub) throw new Error(`plugin requires a subcommand: ${pluginSubcommands.join(', ')}`);
  if (extra.length > 0) throw new Error(`plugin ${rawSub} received unexpected extra arguments`);
  const subcommand = choice('plugin subcommand', rawSub.trim().toLowerCase(), pluginSubcommands);
  const client: PluginClient = rawClient
    ? choice('plugin client', rawClient.trim().toLowerCase(), pluginClients)
    : 'antigravity';
  if (client === 'dsh' && subcommand === 'print-config') {
    throw new Error('dsh has no print-config; use `pharol plugin install dsh --target <dir>`, then add that folder in DSH Settings → Plugins');
  }

  return {
    subcommand,
    client,
    useNpx: Boolean(values.npx),
    target: values.target?.trim() || undefined,
    json: Boolean(values.json),
  };
}

function parsePaper(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      json: { type: 'boolean' },
      verbose: { type: 'boolean' },
      sources: { type: 'string' },
      page: { type: 'string', default: '1' },
      'max-results': { type: 'string' },
      'max-pages': { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.verbose) verboseEnabled = true;
  if (values.help) return;

  const [rawAction, ...rest] = positionals;
  if (!rawAction) throw new Error(`paper requires an action: ${paperActions.join(', ')}`);
  const action = choice('paper action', rawAction.trim().toLowerCase(), paperActions);

  const page = Number(values.page);
  if (!Number.isInteger(page) || page < 1 || page > 5) {
    throw new Error('--page must be an integer from 1 to 5');
  }

  let maxResults: number | undefined;
  if (values['max-results'] !== undefined) {
    const n = Number(values['max-results']);
    const maxCap = action === 'search' ? 50 : 100;
    if (!Number.isInteger(n) || n < 1 || n > maxCap) {
      throw new Error(`--max-results must be an integer from 1 to ${maxCap}`);
    }
    maxResults = n;
  }

  let maxPages: number | undefined;
  if (values['max-pages'] !== undefined) {
    const n = Number(values['max-pages']);
    if (!Number.isInteger(n) || n < 1 || n > 5) {
      throw new Error('--max-pages must be an integer from 1 to 5');
    }
    maxPages = n;
  }

  const target = rest.join(' ').trim();
  if (action !== 'status' && !target) {
    throw new Error(
      action === 'search'
        ? 'paper search requires a query'
        : `paper ${action} requires a DOI or OpenAlex work ID`
    );
  }

  let sources: string | string[] | undefined;
  if (values.sources !== undefined) {
    const trimmed = values.sources.trim().toLowerCase();
    if (trimmed === 'fast' || trimmed === 'fastest' || trimmed === 'all') {
      sources = trimmed;
    } else {
      sources = parseIdList('--sources', trimmed);
    }
  }

  return {
    action,
    target,
    json: values.json,
    sources,
    page,
    maxResults,
    maxPages,
  };
}

function parseKeys(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      json: { type: 'boolean' },
      verbose: { type: 'boolean' },
      stdin: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.verbose) verboseEnabled = true;
  if (values.help) return;

  const [rawSub, ...subArgs] = positionals;
  if (!rawSub) throw new Error(`keys requires a subcommand: ${keysSubcommands.join(', ')}`);
  const subcommand = choice('keys subcommand', rawSub.trim().toLowerCase(), keysSubcommands);

  if ((subcommand === 'list' || subcommand === 'clear' || subcommand === 'import-env') && subArgs.length > 0) {
    throw new Error(`keys ${subcommand} does not accept extra arguments`);
  }
  if ((subcommand === 'set' || subcommand === 'remove') && subArgs.length !== 1) {
    throw new Error(`keys ${subcommand} requires <provider>`);
  }

  return {
    subcommand,
    args: subArgs,
    json: values.json,
    stdin: values.stdin,
  };
}

function parseConfig(args: string[]): {
  subcommand: ConfigSubcommand;
  args: string[];
  json: boolean | undefined;
} | undefined {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      json: { type: 'boolean' },
      verbose: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.verbose) verboseEnabled = true;
  if (values.help) return;

  const [rawSub, ...subArgs] = positionals;
  if (!rawSub) {
    throw new Error(`config requires a subcommand: ${configSubcommands.join(', ')}`);
  }
  const subcommand = choice('config subcommand', rawSub, configSubcommands);

  if ((subcommand === 'show' || subcommand === 'edit' || subcommand === 'export' || subcommand === 'reset') && subArgs.length > 0) {
    throw new Error(`config ${subcommand} does not accept extra arguments`);
  }
  if (subcommand === 'set' && subArgs.length !== 2) {
    throw new Error('config set requires <dot.path> and <value>');
  }
  if (subcommand === 'import' && subArgs.length !== 1) {
    throw new Error('config import requires <file>');
  }

  return {
    subcommand,
    args: subArgs,
    json: values.json,
  };
}

function parseUi(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      port: { type: 'string' },
      host: { type: 'string', default: 'localhost' },
      dir: { type: 'string' },
      dev: { type: 'boolean' },
      rebuild: { type: 'boolean' },
      update: { type: 'boolean' },
      'no-open': { type: 'boolean' },
      'dry-run': { type: 'boolean' },
      json: { type: 'boolean' },
      verbose: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.verbose) verboseEnabled = true;
  if (values.help) return;
  if (positionals.length > 0) {
    throw new Error('ui does not accept positional arguments');
  }

  let port = 3000;
  if (values.port !== undefined) {
    if (!/^\d+$/.test(values.port)) {
      throw new Error('--port must be an integer from 1 to 65535');
    }
    const parsedPort = Number(values.port);
    if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
      throw new Error('--port must be an integer from 1 to 65535');
    }
    port = parsedPort;
  } else if (process.env.PORT && /^\d+$/.test(process.env.PORT.trim())) {
    const envPort = Number(process.env.PORT.trim());
    if (Number.isInteger(envPort) && envPort >= 1 && envPort <= 65535) {
      port = envPort;
    }
  }

  const host = values.host.trim();
  if (!host || /[\s/\\]/.test(host)) {
    throw new Error('--host must be a valid hostname or IP address');
  }

  return {
    port,
    host,
    dir: values.dir,
    dev: Boolean(values.dev),
    rebuild: Boolean(values.rebuild),
    update: Boolean(values.update),
    open: !values['no-open'],
    dryRun: Boolean(values['dry-run']),
    json: Boolean(values.json),
    cliVersion: readCliVersion(),
  };
}

function splitCommandTokens(commandSpec: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < commandSpec.length; i++) {
    const ch = commandSpec[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }

  if (current) tokens.push(current);
  return tokens;
}

function isExistingFile(filePath: string): boolean {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function resolveWindowsExecutable(bin: string): string | null {
  if (isExistingFile(bin)) return bin;
  const pathDirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const pathext = (process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD')
    .split(';')
    .map((ext) => ext.trim())
    .filter(Boolean);
  const hasExt = Boolean(path.extname(bin));

  for (const dir of pathDirs) {
    const candidates = hasExt ? [path.join(dir, bin)] : pathext.map((ext) => path.join(dir, `${bin}${ext}`));
    for (const candidate of candidates) {
      if (isExistingFile(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

async function readSecretInput(label: string, forceStdin: boolean): Promise<string> {
  if (forceStdin || !process.stdin.isTTY) {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks).toString('utf8').trim();
  }

  return new Promise<string>((resolve, reject) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stderr,
      terminal: true,
    });
    const mutableRl = rl as unknown as {
      _writeToOutput?: (str: string) => void;
    };
    const origWrite = mutableRl._writeToOutput;
    let muted = false;

    mutableRl._writeToOutput = (str: string) => {
      if (muted) {
        if (str.includes('\n') || str.includes('\r')) {
          process.stderr.write('\n');
        }
        return;
      }
      if (origWrite) {
        origWrite.call(rl, str);
      } else {
        process.stderr.write(str);
      }
    };

    rl.question(`Enter ${label} key (hidden): `, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
    muted = true;
    rl.on('SIGINT', () => {
      rl.close();
      reject(new Error('Aborted'));
    });
  });
}

async function runKeysCommand(options: {
  subcommand: KeysSubcommand;
  args: string[];
  json?: boolean;
  stdin?: boolean;
}): Promise<number> {
  if (options.subcommand === 'list') {
    const status = await getVaultCredentialStatus(process.env);
    if (options.json) {
      process.stdout.write(`${JSON.stringify(status, null, 2)}\n`);
    } else {
      const fields = getUserConfigFields();
      const lines = fields.map((spec) => {
        const src = status.sources[spec.userConfigField] || 'none';
        const state = status.configured[spec.userConfigField] ? `configured (${src})` : 'not set';
        return `${spec.id.padEnd(18)} ${state}`;
      });
      lines.push(`\nVault: ${status.vaultPath} (${status.usedBytes} / ${status.maxBytes} B)`);
      process.stdout.write(`${lines.join('\n')}\n`);
    }
    return 0;
  }

  if (options.subcommand === 'clear') {
    await clearVaultCredentials();
    if (options.json) {
      process.stdout.write(`${JSON.stringify({ cleared: true })}\n`);
    } else {
      process.stdout.write('Cleared all keys from the shared vault.\n');
    }
    return 0;
  }

  if (options.subcommand === 'remove') {
    const { field, label } = resolveProviderConfigField(options.args[0]);
    await patchVaultCredentials({ [field]: null });
    if (options.json) {
      process.stdout.write(`${JSON.stringify({ removed: field })}\n`);
    } else {
      process.stdout.write(`Removed ${label} key from the shared vault.\n`);
    }
    return 0;
  }

  if (options.subcommand === 'import-env') {
    const patch: Record<string, string> = {};
    const imported: string[] = [];
    for (const spec of getUserConfigFields()) {
      if (!spec.envKey || spec.envKey === 'PHAROL_CREDENTIAL_SECRET') continue;
      const val = process.env[spec.envKey]?.trim();
      if (val) {
        patch[spec.userConfigField] = val;
        imported.push(spec.id);
      }
    }
    if (imported.length === 0) {
      if (options.json) {
        process.stdout.write(`${JSON.stringify({ imported: [] })}\n`);
      } else {
        process.stdout.write('No provider API keys found in environment.\n');
      }
      return 0;
    }
    await patchVaultCredentials(patch);
    if (options.json) {
      process.stdout.write(`${JSON.stringify({ imported })}\n`);
    } else {
      process.stdout.write(`Imported keys into shared vault: ${imported.join(', ')}\n`);
    }
    return 0;
  }

  // keys set <provider> [--stdin]
  const { field, label } = resolveProviderConfigField(options.args[0]);
  const secret = await readSecretInput(label, Boolean(options.stdin));
  if (!secret) {
    process.stderr.write('pharol: key value cannot be empty\n');
    return 2;
  }
  await patchVaultCredentials({ [field]: secret });
  if (options.json) {
    process.stdout.write(`${JSON.stringify({ saved: field, configured: true })}\n`);
  } else {
    process.stdout.write(`Saved ${label} key to shared vault (synced with UI & MCP).\n`);
  }
  return 0;
}

async function runPaperCommand(options: {
  action: PaperAction;
  target: string;
  json?: boolean;
  sources?: string | string[];
  page: number;
  maxResults?: number;
  maxPages?: number;
}): Promise<number> {
  const { runPaperTool } = await import('./paper-tools.js');
  const toolMap: Record<PaperAction, string> = {
    search: 'search_papers',
    get: 'get_paper',
    fulltext: 'get_paper_fulltext',
    citing: 'get_citing_papers',
    referenced: 'get_referenced_papers',
    status: 'openalex_status',
  };

  const args: Record<string, unknown> = {};
  if (options.action === 'search') {
    args.query = options.target;
    args.page = options.page;
    if (options.sources !== undefined) args.sources = options.sources;
    if (options.maxResults !== undefined) args.max_results = options.maxResults;
  } else if (options.action !== 'status') {
    args.identifier = options.target;
    if (options.maxResults !== undefined) args.max_results = options.maxResults;
    if (options.maxPages !== undefined) args.max_pages = options.maxPages;
  }

  const providerDefaults = resolveCliProviderDefaults(process.env);
  const data = await runPaperTool(toolMap[options.action], args, {}, providerDefaults);

  if (options.json) {
    process.stdout.write(`${JSON.stringify(data)}\n`);
    return 0;
  }

  if (options.action === 'fulltext') {
    const rec = data as { available?: boolean; text?: string; reason?: string; paper?: { title?: string } };
    if (rec.available && rec.text) {
      process.stdout.write(`${[rec.paper?.title, rec.text].filter(Boolean).join('\n\n')}\n`);
    } else {
      process.stdout.write(`${rec.reason || 'Full text unavailable.'}\n`);
    }
    return 0;
  }

  if (options.action === 'search' || options.action === 'citing' || options.action === 'referenced') {
    const papers = (data as { papers?: Array<{ title?: string; url?: string; doi?: string }> }).papers ?? [];
    if (papers.length === 0) {
      process.stdout.write('No papers found.\n');
    } else {
      process.stdout.write(
        `${papers.map((p) => `${p.title || 'Untitled'}\n${p.doi || p.url || ''}`).join('\n\n')}\n`
      );
    }
    return 0;
  }

  process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
  return 0;
}

async function runConfigCommand(options: {
  subcommand: ConfigSubcommand;
  args: string[];
  json?: boolean;
}): Promise<number> {
  const {
    loadSearchProfile,
    saveSearchProfile,
    resetSearchProfile,
  } = await import('./search/profile.js');

  if (options.subcommand === 'show' || options.subcommand === 'export') {
    const profile = await loadSearchProfile();
    process.stdout.write(`${JSON.stringify(profile, null, 2)}\n`);
    return 0;
  }

  if (options.subcommand === 'reset') {
    const profile = await resetSearchProfile();
    if (options.json) {
      process.stdout.write(`${JSON.stringify(profile, null, 2)}\n`);
    } else {
      process.stdout.write('Reset search profile to defaults.\n');
    }
    return 0;
  }

  if (options.subcommand === 'set') {
    const [dotPath, rawValue] = options.args;
    try {
      const current = await loadSearchProfile();
      const updated = setProfilePath(current, dotPath, rawValue);
      await saveSearchProfile(updated);
      if (options.json) {
        process.stdout.write(`${JSON.stringify(updated, null, 2)}\n`);
      } else {
        process.stdout.write(`Updated ${dotPath}\n`);
      }
      return 0;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'failed to update profile';
      process.stderr.write(`pharol: ${scrubError(message)}\n`);
      return 1;
    }
  }

  if (options.subcommand === 'import') {
    const filePath = path.resolve(options.args[0]);
    try {
      const rawText = fs.readFileSync(filePath, 'utf8');
      const parsed: unknown = JSON.parse(rawText);
      const saved = await saveSearchProfile(parsed);
      if (options.json) {
        process.stdout.write(`${JSON.stringify(saved, null, 2)}\n`);
      } else {
        process.stdout.write(`Imported search profile from ${filePath}\n`);
      }
      return 0;
    } catch (error) {
      const message =
        error instanceof ProfileValidationError || error instanceof SyntaxError || error instanceof Error
          ? error.message
          : 'failed to import profile';
      process.stderr.write(`pharol: ${scrubError(message)}\n`);
      return 1;
    }
  }

  // config edit (shell-free on Windows as well)
  const current = await loadSearchProfile();
  const tempFile = path.join(
    os.tmpdir(),
    `pharol-config-${process.pid}-${crypto.randomBytes(6).toString('hex')}.json`
  );
  fs.writeFileSync(tempFile, `${JSON.stringify(current, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });

  try {
    const editorSpec =
      process.env.VISUAL?.trim() ||
      process.env.EDITOR?.trim() ||
      (process.platform === 'win32' ? 'notepad' : 'vi');
    const tokens = splitCommandTokens(editorSpec);
    if (tokens.length === 0) {
      process.stderr.write('pharol: no editor configured\n');
      return 1;
    }

    const [rawBin, ...editorArgs] = tokens;
    const bin = process.platform === 'win32' ? (resolveWindowsExecutable(rawBin) ?? rawBin) : rawBin;
    let runResult;
    if (process.platform === 'win32' && /\.(?:cmd|bat)$/i.test(bin)) {
      const comspec = process.env.ComSpec || 'cmd.exe';
      const cmdQuote = (arg: string) => `"${arg.replace(/"/g, '""')}"`;
      const cmdLine = [bin, ...editorArgs, tempFile].map(cmdQuote).join(' ');
      runResult = spawnSync(comspec, ['/d', '/s', '/c', `"${cmdLine}"`], {
        stdio: 'inherit',
        windowsVerbatimArguments: true,
      });
    } else {
      runResult = spawnSync(bin, [...editorArgs, tempFile], { stdio: 'inherit' });
    }

    if (runResult.error || runResult.status !== 0) {
      const detail = runResult.error?.message || `editor exited with status ${String(runResult.status)}`;
      process.stderr.write(`pharol: edit aborted (${scrubError(detail)}); original profile preserved\n`);
      return 1;
    }

    const editedText = fs.readFileSync(tempFile, 'utf8');
    const parsed: unknown = JSON.parse(editedText);
    const validated = validateProfileForWrite(parsed);
    await saveSearchProfile(validated);
    process.stdout.write('Saved validated search profile.\n');
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'invalid edited profile';
    process.stderr.write(`pharol: ${scrubError(message)}; original profile preserved\n`);
    return 1;
  } finally {
    fs.rmSync(tempFile, { force: true });
  }
}

function resolvePluginSourceDir(): string {
  const candidates = [
    path.resolve(__dirname, '../plugin'),
    path.resolve(__dirname, '../packages/plugin'),
    path.resolve(__dirname, '../../packages/plugin'),
  ];
  const found = candidates.find((dir) => fs.existsSync(path.join(dir, 'plugin.json')));
  if (!found) {
    throw new Error('Packaged Pharol plugin assets could not be found');
  }
  return found;
}

function resolveDshBundleDir(): string {
  const candidates = [
    path.resolve(__dirname, '../plugin/dsh'),
    path.resolve(__dirname, '../packages/dsh-plugin'),
    path.resolve(__dirname, '../../packages/dsh-plugin'),
  ];
  const found = candidates.find((dir) => fs.existsSync(path.join(dir, 'cordis.patch.yml')));
  if (!found) throw new Error('Packaged Pharol DSH bundle could not be found');
  return found;
}

/** Stage the self-contained folder for DSH Settings → Plugins → Add plugin → local directory. */
function installDshBundle(target?: string): { targetDir: string; files: string[] } {
  const source = resolveDshBundleDir();
  const targetDir = target ? path.resolve(target) : path.join(os.homedir(), '.dsh', 'pharol-plugin');
  const files = [
    'package.json', 'index.js', 'client.js', 'menu.js', 'cordis.patch.yml', 'provider-catalog.json',
    'icon.svg', 'README.md', 'docs/DETAIL.md', 'locale/en.json', 'locale/zh.json',
    'skills/pharol/SKILL.md', 'skills/pharol/references/operators-and-engines.md',
  ];
  for (const rel of files) {
    const src = path.join(source, rel);
    if (!fs.existsSync(src)) throw new Error(`Packaged Pharol DSH bundle is missing ${rel}; run npm run build:dsh`);
    const dest = path.join(targetDir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
  return { targetDir, files };
}

function buildMcpClientConfig(client: PluginClient, useNpx: boolean) {
  const cliEntry = path.resolve(__filename).replace(/\\/g, '/');
  const serverSpec = useNpx
    ? { command: 'npx', args: ['-y', '@leviant-labs/pharol-cli', 'mcp'] }
    : { command: 'node', args: [cliEntry, 'mcp'] };
  if (client === 'opencode') {
    return {
      mcp: {
        pharol: {
          type: 'local',
          command: [serverSpec.command, ...serverSpec.args],
          enabled: true,
        },
      },
    };
  }
  return {
    mcpServers: {
      pharol: serverSpec,
    },
  };
}

function copyPluginAssets(srcDir: string, targetDir: string): string[] {
  const files = [
    'plugin.json',
    'README.md',
    path.join('rules', 'AGENTS.md'),
    path.join('skills', 'pharol', 'SKILL.md'),
    path.join('skills', 'pharol', 'references', 'operators-and-engines.md'),
  ];
  const copied: string[] = [];
  for (const rel of files) {
    const src = path.join(srcDir, rel);
    if (!fs.existsSync(src)) continue;
    const dest = path.join(targetDir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
    copied.push(rel.replace(/\\/g, '/'));
  }
  return copied;
}

async function runPluginCommand(options: {
  subcommand: PluginSubcommand;
  client: PluginClient;
  useNpx: boolean;
  target?: string;
  json: boolean;
}): Promise<number> {
  if (options.client === 'dsh') {
    const { targetDir, files } = installDshBundle(options.target);
    if (options.json) {
      process.stdout.write(`${JSON.stringify({ client: 'dsh', targetDir, files, note: 'In DSH open Settings → Plugins → Add plugin → local directory, select this folder, enable Pharol, then open Settings → Pharol to configure provider keys and search policy.' }, null, 2)}\n`);
    } else {
      process.stdout.write(`Prepared the Pharol bundle for DeepSeek Harness at ${targetDir}\nIn DSH, open Settings → Plugins → Add plugin → local directory and select that folder.\nThen open Settings → Pharol for provider keys and search policy. It reuses your installed Pharol CLI; keys already in DSH Models or the environment are inherited automatically.\n`);
    }
    return 0;
  }

  const config = buildMcpClientConfig(options.client, options.useNpx);
  if (options.subcommand === 'print-config') {
    process.stdout.write(`${JSON.stringify(config, null, 2)}\n`);
    return 0;
  }

  if (options.client !== 'antigravity') {
    if (options.json) {
      process.stdout.write(
        `${JSON.stringify({ client: options.client, config, note: 'Paste config into your client MCP settings.' }, null, 2)}\n`
      );
    } else {
      process.stdout.write(
        `Add this MCP server configuration to ${options.client}:\n\n${JSON.stringify(config, null, 2)}\n`
      );
    }
    return 0;
  }

  const srcDir = resolvePluginSourceDir();
  const targetDir = options.target
    ? path.resolve(options.target)
    : path.join(os.homedir(), '.gemini', 'config', 'plugins', 'pharol');
  const copied = copyPluginAssets(srcDir, targetDir);
  const mcpConfigPath = path.join(targetDir, 'mcp_config.json');
  fs.mkdirSync(targetDir, { recursive: true });
  fs.writeFileSync(mcpConfigPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
  copied.push('mcp_config.json');

  if (options.json) {
    process.stdout.write(
      `${JSON.stringify({ client: 'antigravity', targetDir, files: copied, config }, null, 2)}\n`
    );
  } else {
    process.stdout.write(
      `Installed Pharol plugin for Antigravity at ${targetDir}\nFiles: ${copied.join(', ')}\n`
    );
  }
  return 0;
}

async function runMcpCommand(): Promise<number> {
  const { runStdioMcpServer } = await import('./mcp-stdio.js');
  return runStdioMcpServer({
    getContext: async () => {
      const vault = await readVaultCredentials();
      const providerDefaults = resolveCliProviderDefaults(process.env);
      return {
        providerContext: { providerDefaults },
        allowMutations: true,
        secretValues: collectActiveSecretValues(process.env, vault),
        getKeyStatus: async () => getVaultCredentialStatus(process.env),
      };
    },
  });
}

async function main(args: string[]): Promise<number> {
  if (args.includes('--verbose')) {
    verboseEnabled = true;
  }
  const [command, ...rest] = args.filter((arg) => arg !== '--verbose');
  if (!command || command === '--help' || command === '-h') {
    process.stdout.write(help);
    return 0;
  }
  if (command === '--version' || command === '-v') {
    process.stdout.write(`${readCliVersion()}\n`);
    return 0;
  }

  let options:
    | ({ command: 'search' } & NonNullable<ReturnType<typeof parseSearch>>)
    | ({ command: 'read' } & NonNullable<ReturnType<typeof parseRead>>)
    | ({ command: 'paper' } & NonNullable<ReturnType<typeof parsePaper>>)
    | ({ command: 'keys' } & NonNullable<ReturnType<typeof parseKeys>>)
    | ({ command: 'config' } & NonNullable<ReturnType<typeof parseConfig>>)
    | ({ command: 'plugin' } & NonNullable<ReturnType<typeof parsePlugin>>)
    | ({ command: 'ui' } & NonNullable<ReturnType<typeof parseUi>>)
    | { command: 'mcp' }
    | undefined;

  try {
    if (command === 'search') {
      const parsed = parseSearch(rest);
      if (parsed) options = { command, ...parsed };
    } else if (command === 'read') {
      const parsed = parseRead(rest);
      if (parsed) options = { command, ...parsed };
    } else if (command === 'paper') {
      const parsed = parsePaper(rest);
      if (parsed) options = { command, ...parsed };
    } else if (command === 'keys') {
      const parsed = parseKeys(rest);
      if (parsed) options = { command, ...parsed };
    } else if (command === 'config') {
      const parsed = parseConfig(rest);
      if (parsed) options = { command, ...parsed };
    } else if (command === 'plugin') {
      const parsed = parsePlugin(rest);
      if (parsed) options = { command, ...parsed };
    } else if (command === 'ui') {
      const parsed = parseUi(rest);
      if (parsed) options = { command, ...parsed };
    } else if (command === 'mcp') {
      if (rest.includes('--help') || rest.includes('-h')) {
        options = undefined;
      } else if (rest.length > 0) {
        throw new Error('mcp does not accept extra arguments');
      } else {
        options = { command: 'mcp' };
      }
    } else {
      throw new Error('expected search, read, paper, keys, config, plugin, ui, or mcp command');
    }
  } catch (error) {
    process.stderr.write(
      `pharol: ${scrubError(error instanceof Error ? error.message : 'invalid arguments')}\nSee pharol --help.\n`
    );
    return 2;
  }

  if (!options) {
    process.stdout.write(help);
    return 0;
  }

  if (options.command === 'mcp') {
    return runMcpCommand();
  }
  if (options.command === 'plugin') {
    return runPluginCommand(options);
  }
  if (options.command === 'ui') {
    const { runUiCommand } = await import('./ui-launcher.js');
    return runUiCommand(options);
  }
  if (options.command === 'config') {
    return runConfigCommand(options);
  }
  if (options.command === 'keys') {
    return runKeysCommand(options);
  }
  if (options.command === 'paper') {
    return runPaperCommand(options);
  }

  // Strictly validate explicit --profile JSON files before searching (no silent fallback)
  if (options.command === 'search' && options.profileFilePath) {
    const rawText = fs.readFileSync(options.profileFilePath, 'utf8');
    const parsedJson: unknown = JSON.parse(rawText);
    validateProfileForWrite(parsedJson);
  }

  const providerDefaults = resolveCliProviderDefaults(process.env);
  if (options.command === 'read') {
    const { formatReaderOutput, readWebpage } = await import('./reader-service.js');
    const content = await readWebpage(options.url, { providerDefaults });
    const formatted = formatReaderOutput(content, {
      format: options.format,
      maxChars: options.format === 'json' ? undefined : options.maxChars,
      offset: options.format === 'json' ? undefined : options.offset,
      includeMetaHeader: options.format === 'markdown' && options.meta,
    });
    process.stdout.write(`${formatted.text}\n`);
    return 0;
  }

  const { runMetasearch } = await import('./server-search.js');
  const rawResult = await runMetasearch({
    ...options.search,
    includeSyntheticFallbacks: false,
    ...(options.policyOverrides ? { policyOverrides: options.policyOverrides } : {}),
    providerDefaults,
  });
  const result =
    options.limit !== undefined
      ? { ...rawResult, results: rawResult.results.slice(0, options.limit) }
      : rawResult;
  if (options.json) {
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } else if (result.results.length) {
    process.stdout.write(`${result.results.map((item) => `${item.title}\n${item.url}`).join('\n\n')}\n`);
  } else {
    process.stdout.write('No results.\n');
  }
  return 0;
}

process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EPIPE') process.exit(0);
  throw error;
});

void main(process.argv.slice(2))
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    const command =
      process.argv[2] === 'read'
        ? 'read'
        : process.argv[2] === 'config'
        ? 'config'
        : process.argv[2] === 'keys'
        ? 'keys'
        : process.argv[2] === 'paper'
        ? 'paper'
        : process.argv[2] === 'mcp'
        ? 'mcp'
        : process.argv[2] === 'ui'
        ? 'ui'
        : 'search';
    const rawDetail =
      error instanceof Error ? (verboseEnabled && error.stack ? error.stack : error.message) : String(error);
    const safeDetail = scrubError(rawDetail);
    process.stderr.write(`pharol: ${command} failed: ${safeDetail}\n`);
    process.exitCode = 1;
  });
