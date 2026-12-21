import {
  buildJsonRpcError,
  buildJsonRpcSuccess,
  LEGACY_MCP_TOOL_MIGRATION,
  SEARX_MCP_SERVER_INFO,
  SEARX_MCP_TOOLS,
} from './mcp-tools';
import { runPaperTool } from './paper-tools';
import type { ProviderContext } from './provider-config';
import { getCapabilitiesEnvMap } from './providers/manifest';
import {
  formatReaderOutput,
  readWebpage,
  ReaderError,
} from './reader-service';
import { BANG_SHORTCUTS } from './search-engine';
import { loadSearchProfile, resetSearchProfile, saveSearchProfile } from './search/profile';
import {
  parsePolicyOverridesFromArgs,
  ProfileValidationError,
  setProfilePath,
} from './search/profile-schema';
import { redactSecrets } from './search/redact';
import type {
  NewsAccessFilter,
  SearchCategory,
  SearchRegion,
  TimeRange,
} from './search-types';
import { snapshotRedactedCooldowns } from './server-cache';
import { runMetasearch } from './server-search';
import { getSuggestions } from './suggest-service';
import { getWeatherForecast } from './weather-service';

const SUPPORTED_PROTOCOL_VERSIONS = ['2025-03-26', '2024-11-05'] as const;
const VALID_CATEGORIES = new Set<SearchCategory>([
  'all',
  'news',
  'code',
  'science',
  'images',
  'videos',
]);
const VALID_REGIONS = new Set<SearchRegion>([
  'auto',
  'global',
  'pt-PT',
  'pt-BR',
  'en-US',
  'en-GB',
  'es-ES',
  'fr-FR',
  'de-DE',
]);
const VALID_TIME_RANGES = new Set<TimeRange>(['all', 'day', 'week', 'month', 'year']);
const VALID_TOPICS = new Set(['TOP', 'TECHNOLOGY', 'SCIENCE', 'BUSINESS']);
const VALID_ACCESS = new Set<NewsAccessFilter>(['free', 'open-wire', 'all']);

const PAPER_ACTION_TO_TOOL: Record<string, string> = {
  search: 'search_papers',
  get: 'get_paper',
  fulltext: 'get_paper_fulltext',
  citing: 'get_citing_papers',
  referenced: 'get_referenced_papers',
  status: 'openalex_status',
};

export interface McpExecutionContext {
  providerContext: ProviderContext;
  allowMutations: boolean;
  acceptLanguage?: string;
  getKeyStatus?: () => Promise<unknown>;
  secretValues?: string[];
}

function asTextResult(payload: unknown) {
  return {
    content: [
      {
        type: 'text' as const,
        text: typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2),
      },
    ],
  };
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number | null {
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    return null;
  }
  return value;
}

function buildEnvActiveMap(): Record<string, boolean> {
  const active: Record<string, boolean> = {};
  for (const [key, envName] of Object.entries(getCapabilitiesEnvMap())) {
    active[key] = Boolean(process.env[envName]?.trim());
  }
  active.gemini = Boolean(process.env.GEMINI_API_KEY?.trim());
  return active;
}

function scrubMessage(message: string, ctx: McpExecutionContext): string {
  const secrets: Array<string | undefined> = [...(ctx.secretValues ?? [])];
  const userConfig = ctx.providerContext.userConfig;
  const defaults = ctx.providerContext.providerDefaults;
  if (userConfig) secrets.push(...Object.values(userConfig));
  if (defaults) secrets.push(...Object.values(defaults));
  return redactSecrets(message, secrets);
}

async function handlePharolSearch(args: Record<string, unknown>, ctx: McpExecutionContext) {
  const mode = typeof args.mode === 'string' ? args.mode.trim().toLowerCase() : 'search';
  if (mode !== 'search' && mode !== 'suggest' && mode !== 'weather') {
    return { error: { code: -32602, message: 'Invalid params: mode must be search, suggest, or weather' } };
  }

  const query = typeof args.query === 'string' ? args.query.trim() : '';

  if (mode === 'suggest') {
    if (!query) {
      return { error: { code: -32602, message: 'Invalid params: query is required for mode="suggest"' } };
    }
    const region =
      typeof args.region === 'string' && VALID_REGIONS.has(args.region as SearchRegion)
        ? (args.region as SearchRegion)
        : 'auto';
    const suggestions = await getSuggestions(query, {
      region,
      acceptLanguage: ctx.acceptLanguage,
    });
    return { result: asTextResult({ query, suggestions }) };
  }

  if (mode === 'weather') {
    const city = query || 'London';
    const weather = await getWeatherForecast({ city });
    return { result: asTextResult(weather) };
  }

  // mode === 'search'
  const categoryRaw = typeof args.category === 'string' ? args.category.trim().toLowerCase() : 'all';
  if (!VALID_CATEGORIES.has(categoryRaw as SearchCategory)) {
    return {
      error: {
        code: -32602,
        message: 'Invalid params: category must be one of all, news, code, science, images, videos',
      },
    };
  }
  const category = categoryRaw as SearchCategory;

  const regionRaw = typeof args.region === 'string' ? args.region.trim() : 'auto';
  if (!VALID_REGIONS.has(regionRaw as SearchRegion)) {
    return {
      error: { code: -32602, message: `Invalid params: unsupported region "${regionRaw}"` },
    };
  }
  const region = regionRaw as SearchRegion;

  const timeRangeRaw = typeof args.timeRange === 'string' ? args.timeRange.trim().toLowerCase() : 'all';
  if (!VALID_TIME_RANGES.has(timeRangeRaw as TimeRange)) {
    return {
      error: {
        code: -32602,
        message: 'Invalid params: timeRange must be one of all, day, week, month, year',
      },
    };
  }
  const timeRange = timeRangeRaw as TimeRange;

  const page = clampInt(args.page, 1, 1, 10);
  if (page === null) {
    return { error: { code: -32602, message: 'Invalid params: page must be an integer from 1 to 10' } };
  }

  const limit = clampInt(args.limit, 15, 1, 25);
  if (limit === null) {
    return { error: { code: -32602, message: 'Invalid params: limit must be an integer from 1 to 25' } };
  }

  let newsTopic: 'TOP' | 'TECHNOLOGY' | 'SCIENCE' | 'BUSINESS' | undefined;
  if (args.topic !== undefined) {
    const topicVal = typeof args.topic === 'string' ? args.topic.trim().toUpperCase() : '';
    if (!VALID_TOPICS.has(topicVal)) {
      return {
        error: { code: -32602, message: 'Invalid params: topic must be TOP, TECHNOLOGY, SCIENCE, or BUSINESS' },
      };
    }
    newsTopic = topicVal as 'TOP' | 'TECHNOLOGY' | 'SCIENCE' | 'BUSINESS';
  }

  let newsAccess: NewsAccessFilter | undefined;
  if (args.access !== undefined) {
    const accessVal = typeof args.access === 'string' ? args.access.trim().toLowerCase() : '';
    if (!VALID_ACCESS.has(accessVal as NewsAccessFilter)) {
      return {
        error: { code: -32602, message: 'Invalid params: access must be free, open-wire, or all' },
      };
    }
    newsAccess = accessVal as NewsAccessFilter;
  }

  const parsedOverrides = parsePolicyOverridesFromArgs(args);
  if (parsedOverrides.error) {
    return { error: { code: -32602, message: parsedOverrides.error } };
  }

  const isNewsRequest = category === 'news' || /(?:^|\s)!news(?=\s|$)/i.test(query);
  if (!query && !isNewsRequest) {
    return {
      error: {
        code: -32602,
        message: 'Invalid params: query is required (except when category="news" headlines)',
      },
    };
  }

  const enginesParam = Array.isArray(args.engines) ? args.engines.join(',') : null;
  const searchData = await runMetasearch({
    rawQuery: query,
    category,
    timeRange,
    enginesParam,
    page,
    region,
    newsTopic,
    newsAccess,
    includeSyntheticFallbacks: false,
    acceptLanguage: ctx.acceptLanguage,
    policyOverrides: parsedOverrides.overrides,
    ...ctx.providerContext,
  });

  const parsedSummary = {
    cleanQuery: searchData.parsedQuery.cleanQuery,
    timeRange: searchData.parsedQuery.timeRange ?? timeRange,
    region: searchData.parsedQuery.regionOverride ?? region,
    ...(searchData.parsedQuery.bang ? { bang: searchData.parsedQuery.bang.bang } : {}),
    ...(searchData.parsedQuery.exactPhrases.length > 0
      ? { exactPhrases: searchData.parsedQuery.exactPhrases }
      : {}),
    ...(searchData.parsedQuery.newsTopic ? { newsTopic: searchData.parsedQuery.newsTopic } : {}),
    ...(searchData.parsedQuery.newsAccess ? { newsAccess: searchData.parsedQuery.newsAccess } : {}),
  };

  return {
    result: asTextResult({
      query: searchData.query,
      parsedQuery: parsedSummary,
      category: searchData.category,
      totalResults: searchData.totalResults,
      timeTakenMs: searchData.timeTakenMs,
      enginesUsed: searchData.enginesUsed,
      engineHealth: searchData.engineHealth,
      ...(searchData.warnings && searchData.warnings.length > 0
        ? { warnings: searchData.warnings }
        : {}),
      knowledgeBox: searchData.knowledgeBox || null,
      conceptOverview: searchData.conceptOverview || null,
      instantAnswer: searchData.instantAnswer || null,
      results: searchData.results.slice(0, limit).map((r) => ({
        title: r.title,
        url: r.url,
        snippet: r.snippet,
        engine: r.engine,
        publishedDate: r.publishedDate,
        score: r.score,
        ...(r.doi ? { doi: r.doi } : {}),
        ...(r.pdfUrl ? { pdfUrl: r.pdfUrl } : {}),
        ...(r.authors ? { authors: r.authors } : {}),
        ...(r.journal ? { journal: r.journal } : {}),
        ...(r.citations !== undefined ? { citations: r.citations } : {}),
        ...(r.accessType ? { accessType: r.accessType } : {}),
      })),
    }),
  };
}

async function handlePharolRead(args: Record<string, unknown>, ctx: McpExecutionContext) {
  const singleUrl = typeof args.url === 'string' ? args.url.trim() : '';
  const hasBatch = args.urls !== undefined;
  let urls: string[] = [];

  if (hasBatch) {
    if (
      !Array.isArray(args.urls) ||
      args.urls.length === 0 ||
      args.urls.length > 5 ||
      args.urls.some((item) => typeof item !== 'string' || !item.trim())
    ) {
      return {
        error: {
          code: -32602,
          message: 'Invalid params: urls must be an array of 1 to 5 non-empty URL strings',
        },
      };
    }
    urls = args.urls.map((item) => item.trim());
  } else if (singleUrl) {
    urls = [singleUrl];
  } else {
    return {
      error: {
        code: -32602,
        message: 'Invalid params: provide either url or urls (1 to 5 public HTTP(S) URLs)',
      },
    };
  }

  const format = typeof args.format === 'string' ? args.format.trim().toLowerCase() : 'markdown';
  if (format !== 'markdown' && format !== 'text' && format !== 'json') {
    return { error: { code: -32602, message: 'Invalid params: format must be markdown, text, or json' } };
  }

  const maxChars = clampInt(args.maxChars, 16_000, 500, 100_000);
  if (maxChars === null) {
    return {
      error: {
        code: -32602,
        message: 'Invalid params: maxChars must be an integer from 500 to 100000',
      },
    };
  }

  const offset = clampInt(args.offset, 0, 0, 10_000_000);
  if (offset === null) {
    return {
      error: {
        code: -32602,
        message: 'Invalid params: offset must be a non-negative integer',
      },
    };
  }

  if (!hasBatch) {
    try {
      const content = await readWebpage(urls[0], ctx.providerContext);
      const formatted = formatReaderOutput(content, {
        format,
        maxChars: format === 'json' ? undefined : maxChars,
        offset: format === 'json' ? undefined : offset,
        includeMetaHeader: format === 'markdown',
      });
      return { result: asTextResult(formatted.text) };
    } catch (err) {
      if (err instanceof ReaderError && (err.code === 'missing_url' || err.code === 'invalid_url')) {
        return { error: { code: -32602, message: err.message } };
      }
      throw err;
    }
  }

  const settled = await Promise.allSettled(
    urls.map(async (targetUrl) => {
      const content = await readWebpage(targetUrl, ctx.providerContext);
      const formatted = formatReaderOutput(content, {
        format,
        maxChars: format === 'json' ? undefined : maxChars,
        offset: format === 'json' ? undefined : offset,
        includeMetaHeader: format === 'markdown',
      });
      return {
        url: targetUrl,
        ok: true as const,
        extractor: content.extractor || 'direct',
        accessType: content.accessType || 'unknown',
        accessBlocked: Boolean(content.accessBlocked),
        totalChars: formatted.totalChars,
        truncated: formatted.truncated,
        ...(formatted.nextOffset !== undefined ? { nextOffset: formatted.nextOffset } : {}),
        ...(format === 'json' ? { content } : { text: formatted.text }),
      };
    })
  );

  const items = settled.map((entry, idx) => {
    if (entry.status === 'fulfilled') return entry.value;
    const rawMsg = entry.reason instanceof Error ? entry.reason.message : 'Unable to read URL';
    return {
      url: urls[idx],
      ok: false as const,
      error: scrubMessage(rawMsg, ctx),
    };
  });

  return { result: asTextResult({ count: items.length, items }) };
}

async function handlePharolPaper(args: Record<string, unknown>, ctx: McpExecutionContext) {
  const action = typeof args.action === 'string' ? args.action.trim().toLowerCase() : '';
  const mappedTool = PAPER_ACTION_TO_TOOL[action];
  if (!mappedTool) {
    return {
      error: {
        code: -32602,
        message: 'Invalid params: action must be search, get, fulltext, citing, referenced, or status',
      },
    };
  }

  const forwardedArgs: Record<string, unknown> = { ...args };
  if (args.maxResults !== undefined && args.max_results === undefined) {
    forwardedArgs.max_results = args.maxResults;
  }
  if (args.maxPages !== undefined && args.max_pages === undefined) {
    forwardedArgs.max_pages = args.maxPages;
  }

  const data = await runPaperTool(
    mappedTool,
    forwardedArgs,
    ctx.providerContext.userConfig,
    ctx.providerContext.providerDefaults
  );
  return { result: asTextResult(data) };
}

async function handlePharolConfig(args: Record<string, unknown>, ctx: McpExecutionContext) {
  const action = typeof args.action === 'string' ? args.action.trim().toLowerCase() : '';
  if (!['show', 'set', 'reset', 'keys_status', 'capabilities'].includes(action)) {
    return {
      error: {
        code: -32602,
        message: 'Invalid params: action must be show, set, reset, keys_status, or capabilities',
      },
    };
  }

  if (action === 'show') {
    const profile = await loadSearchProfile();
    return { result: asTextResult({ profile, liveCooldowns: snapshotRedactedCooldowns() }) };
  }

  if (action === 'keys_status') {
    if (ctx.getKeyStatus) {
      return { result: asTextResult(await ctx.getKeyStatus()) };
    }
    return {
      result: asTextResult({
        envKeysActive: buildEnvActiveMap(),
        note: 'Manage shared keys with `pharol keys` or Settings UI. Raw secrets are never exposed via MCP.',
      }),
    };
  }

  if (action === 'capabilities') {
    return {
      result: asTextResult({
        server: SEARX_MCP_SERVER_INFO,
        tools: SEARX_MCP_TOOLS.map((t) => t.name),
        bangs: BANG_SHORTCUTS.map((b) => ({ bang: b.bang, category: b.category, description: b.description })),
        inlineModifiers: ['from:today|week|month|year|all', 'in:<region>', 'access:free|open-wire|all', 'topic:top|technology|science|business', 'site:', 'filetype:', 'intitle:', '-exclude'],
        envKeysActive: buildEnvActiveMap(),
        mutationsAllowed: ctx.allowMutations,
      }),
    };
  }

  // Mutating actions require explicit local stdio or verified loopback HTTP authorization
  if (!ctx.allowMutations) {
    return {
      error: {
        code: -32003,
        message: 'Forbidden: pharol_config mutations are allowed only over local stdio (pharol mcp) or verified same-origin loopback HTTP.',
      },
    };
  }

  if (action === 'reset') {
    const profile = await resetSearchProfile();
    return { result: asTextResult({ reset: true, profile }) };
  }

  // action === 'set'
  const dotPath = typeof args.path === 'string' ? args.path.trim() : '';
  const value = args.value;
  if (!dotPath || typeof value !== 'string') {
    return {
      error: {
        code: -32602,
        message: 'Invalid params: path and string value are required for action="set"',
      },
    };
  }

  try {
    const current = await loadSearchProfile();
    const updated = setProfilePath(current, dotPath, value);
    const saved = await saveSearchProfile(updated);
    return { result: asTextResult({ updated: dotPath, profile: saved }) };
  } catch (err) {
    if (err instanceof ProfileValidationError || err instanceof Error) {
      return { error: { code: -32602, message: scrubMessage(err.message, ctx) } };
    }
    throw err;
  }
}

/**
 * Shared JSON-RPC 2.0 MCP message dispatcher used by both `pharol mcp` (stdio)
 * and `/api/mcp` (HTTP). Returns `null` for notifications (no response frame).
 */
export async function handleMcpMessage(
  msg: unknown,
  ctx: McpExecutionContext
): Promise<Record<string, unknown> | null> {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
    return buildJsonRpcError(null, -32600, 'Invalid Request: expected JSON-RPC object');
  }

  const record = msg as {
    id?: string | number | null;
    method?: unknown;
    params?: Record<string, unknown>;
  };
  const hasId = Object.hasOwn(record, 'id') && record.id !== undefined;
  const id = hasId ? (record.id ?? null) : null;
  const method = record.method;

  if (!method || typeof method !== 'string') {
    return hasId ? buildJsonRpcError(id, -32600, 'Invalid Request: missing method') : null;
  }

  // Notifications must never receive a reply frame (especially over stdio)
  if (!hasId || method.startsWith('notifications/')) {
    return null;
  }

  const params = record.params && typeof record.params === 'object' ? record.params : {};

  if (method === 'initialize') {
    const requested = typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
    const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(
      requested as (typeof SUPPORTED_PROTOCOL_VERSIONS)[number]
    )
      ? requested
      : SUPPORTED_PROTOCOL_VERSIONS[0];
    return buildJsonRpcSuccess(id, {
      protocolVersion,
      capabilities: { tools: {} },
      serverInfo: SEARX_MCP_SERVER_INFO,
    });
  }

  if (method === 'ping') {
    return buildJsonRpcSuccess(id, {});
  }

  if (method === 'tools/list') {
    return buildJsonRpcSuccess(id, { tools: SEARX_MCP_TOOLS });
  }

  if (method === 'tools/call') {
    const toolName = typeof params.name === 'string' ? params.name : '';
    const args =
      params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
        ? (params.arguments as Record<string, unknown>)
        : {};

    try {
      let outcome:
        | { result: unknown; error?: undefined }
        | { error: { code: number; message: string }; result?: undefined };

      if (toolName === 'pharol_search') {
        outcome = await handlePharolSearch(args, ctx);
      } else if (toolName === 'pharol_read') {
        outcome = await handlePharolRead(args, ctx);
      } else if (toolName === 'pharol_paper') {
        outcome = await handlePharolPaper(args, ctx);
      } else if (toolName === 'pharol_config') {
        outcome = await handlePharolConfig(args, ctx);
      } else if (Object.hasOwn(LEGACY_MCP_TOOL_MIGRATION, toolName)) {
        return buildJsonRpcError(
          id,
          -32601,
          `Tool "${toolName}" was replaced in v2.0.0. ${LEGACY_MCP_TOOL_MIGRATION[toolName]}`
        );
      } else {
        return buildJsonRpcError(id, -32601, `Tool not found: ${toolName}`);
      }

      if (outcome.error) {
        return buildJsonRpcError(id, outcome.error.code, scrubMessage(outcome.error.message, ctx));
      }
      return buildJsonRpcSuccess(id, outcome.result);
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : 'Tool execution error';
      return buildJsonRpcError(id, -32000, scrubMessage(rawMessage, ctx));
    }
  }

  return buildJsonRpcError(id, -32601, `Method not found: ${method}`);
}
