#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { isKnownProviderId } from './providers/manifest';
import {
  EXECUTION_STRATEGIES,
  FUSION_METHODS,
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
import type { SearchCategory, SearchRegion, TimeRange } from './search-types';

const categories = ['all', 'images', 'videos', 'news', 'code', 'science'] as const satisfies readonly SearchCategory[];
const regions = ['auto', 'global', 'pt-PT', 'pt-BR', 'en-US', 'en-GB', 'es-ES', 'fr-FR', 'de-DE'] as const satisfies readonly SearchRegion[];
const timeRanges = ['all', 'day', 'week', 'month', 'year'] as const satisfies readonly TimeRange[];
const configSubcommands = ['show', 'set', 'edit', 'export', 'import', 'reset'] as const;
type ConfigSubcommand = (typeof configSubcommands)[number];

const help = `Usage: pharol search [options] <query>
       pharol read [--json] <url>
       pharol config <show|set|edit|export|import|reset> [args]

Common options:
  --json                 Print one JSON response
  -h, --help             Show this help

Search options:
  --category <name>      ${categories.join(', ')} (default: all)
  --region <name>        ${regions.join(', ')} (default: auto)
  --time-range <range>   ${timeRanges.join(', ')} (default: all)
  --engines <ids>        Comma-separated engine IDs, e.g. duckduckgo,marginalia
  --page <number>        Result page from 1 to 10 (default: 1)
  --fusion <method>      ${FUSION_METHODS.join(', ')}
  --strategy <mode>      ${EXECUTION_STRATEGIES.join(', ')} (scoped to category AI pool)
  --tier1 <ids>          Comma-separated Tier 1 provider IDs for category AI pool
  --no-ai                Disable AI providers for this search
  --profile <name|path>  balanced, zero-ai, max-recall, or path to profile JSON

Config commands:
  config show            Print the active search profile as JSON
  config set <k> <v>     Set a dot-path field (e.g. fusion.method consensus)
  config edit            Open the profile in $VISUAL/$EDITOR and validate on save
  config export          Print the active profile JSON for backup or scripting
  config import <file>   Validate and save a profile JSON file
  config reset           Restore the default search profile

Read extracts a public webpage using the same reader as the web app.
Provider keys are read from environment variables. No web server is required.
`;

function choice<T extends string>(name: string, value: string, choices: readonly T[]): T {
  const match = choices.find((item) => item === value);
  if (match === undefined) throw new Error(`${name} must be one of: ${choices.join(', ')}`);
  return match;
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

function parseSearch(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      json: { type: 'boolean' },
      category: { type: 'string', default: 'all' },
      region: { type: 'string', default: 'auto' },
      'time-range': { type: 'string', default: 'all' },
      engines: { type: 'string' },
      page: { type: 'string', default: '1' },
      fusion: { type: 'string' },
      strategy: { type: 'string' },
      tier1: { type: 'string' },
      'no-ai': { type: 'boolean' },
      profile: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) return;

  const rawQuery = positionals.join(' ').trim();
  if (!rawQuery) throw new Error('a search query is required');
  if (!/^(?:[1-9]|10)$/.test(values.page)) throw new Error('--page must be an integer from 1 to 10');

  const engines = parseIdList('--engines', values.engines);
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

  if (values.profile !== undefined) {
    const candidate = values.profile.trim();
    const presetKey = candidate.toLowerCase();
    if (!candidate) {
      throw new Error('--profile requires a preset name or JSON file path');
    }
    if (presetKey in PROFILE_PRESETS) {
      policyOverrides.profile = presetKey;
    } else {
      const resolved = path.resolve(candidate);
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
        throw new Error('--profile must be balanced, zero-ai, max-recall, or an existing JSON file');
      }
      policyOverrides.profile = resolved;
    }
    hasOverrides = true;
  }

  return {
    json: values.json,
    ...(hasOverrides ? { policyOverrides } : {}),
    search: {
      rawQuery,
      category: choice('--category', values.category, categories),
      region: choice('--region', values.region, regions),
      timeRange: choice('--time-range', values['time-range'], timeRanges),
      enginesParam: engines?.join(','),
      page: Number(values.page),
    },
  };
}

function parseRead(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      json: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) return;
  if (positionals.length !== 1) throw new Error('read requires exactly one URL');

  const url = positionals[0].trim();
  const message = 'read requires an HTTP(S) URL without embedded credentials';
  if (!/^https?:\/\//i.test(url) || !URL.canParse(url)) throw new Error(message);
  const { username, password } = new URL(url);
  if (username || password) throw new Error(message);
  return { url, json: values.json };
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
      help: { type: 'boolean', short: 'h' },
    },
  });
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
      process.stderr.write(`pharol: ${message}\n`);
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
      process.stderr.write(`pharol: ${message}\n`);
      return 1;
    }
  }

  // config edit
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

    const [bin, ...editorArgs] = tokens;
    let runResult = spawnSync(bin, [...editorArgs, tempFile], { stdio: 'inherit' });
    if (
      process.platform === 'win32' &&
      runResult.error &&
      (runResult.error as NodeJS.ErrnoException).code === 'ENOENT'
    ) {
      runResult = spawnSync(`${editorSpec} "${tempFile}"`, { stdio: 'inherit', shell: true });
    }

    if (runResult.error || runResult.status !== 0) {
      const detail = runResult.error?.message || `editor exited with status ${String(runResult.status)}`;
      process.stderr.write(`pharol: edit aborted (${detail}); original profile preserved\n`);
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
    process.stderr.write(`pharol: ${message}; original profile preserved\n`);
    return 1;
  } finally {
    fs.rmSync(tempFile, { force: true });
  }
}

async function main(args: string[]): Promise<number> {
  const [command, ...rest] = args;
  if (!command || command === '--help' || command === '-h') {
    process.stdout.write(help);
    return 0;
  }

  let options:
    | ({ command: 'search' } & NonNullable<ReturnType<typeof parseSearch>>)
    | ({ command: 'read' } & NonNullable<ReturnType<typeof parseRead>>)
    | ({ command: 'config' } & NonNullable<ReturnType<typeof parseConfig>>)
    | undefined;

  try {
    if (command === 'search') {
      const parsed = parseSearch(rest);
      if (parsed) options = { command, ...parsed };
    } else if (command === 'read') {
      const parsed = parseRead(rest);
      if (parsed) options = { command, ...parsed };
    } else if (command === 'config') {
      const parsed = parseConfig(rest);
      if (parsed) options = { command, ...parsed };
    } else {
      throw new Error('expected the search, read, or config command');
    }
  } catch (error) {
    process.stderr.write(`pharol: ${error instanceof Error ? error.message : 'invalid arguments'}\nSee pharol --help.\n`);
    return 2;
  }

  if (!options) {
    process.stdout.write(help);
    return 0;
  }

  if (options.command === 'config') {
    return runConfigCommand(options);
  }

  const { readOperatorProviders } = await import('./provider-config.js');
  const providerDefaults = readOperatorProviders(process.env);
  if (options.command === 'read') {
    const { readWebpage } = await import('./reader-service.js');
    const content = await readWebpage(options.url, { providerDefaults });
    if (options.json) {
      process.stdout.write(`${JSON.stringify(content)}\n`);
    } else {
      process.stdout.write(`${[content.title, ...content.paragraphs].join('\n\n')}\n`);
    }
    return 0;
  }

  const { runMetasearch } = await import('./server-search.js');
  const result = await runMetasearch({
    ...options.search,
    ...(options.policyOverrides ? { policyOverrides: options.policyOverrides } : {}),
    providerDefaults,
  });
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

void main(process.argv.slice(2)).then((code) => { process.exitCode = code; }).catch(() => {
  const command =
    process.argv[2] === 'read'
      ? 'read'
      : process.argv[2] === 'config'
      ? 'config'
      : 'search';
  process.stderr.write(`pharol: ${command} failed\n`);
  process.exitCode = 1;
});
