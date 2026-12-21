export interface McpToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
}

export const SEARX_MCP_SERVER_INFO = {
  name: 'pharol-mcp',
  version: '2.0.0',
};

export const LEGACY_MCP_TOOL_MIGRATION: Record<string, string> = {
  web_search: 'Use pharol_search (default category "all", mode "search").',
  news_search: 'Use pharol_search with category="news" (or query prefix "!news").',
  academic_search: 'Use pharol_search with category="science" (or query prefix "!paper").',
  read_webpage: 'Use pharol_read with url and optional format ("markdown"|"text"|"json").',
  suggest_queries: 'Use pharol_search with mode="suggest".',
  get_weather: 'Use pharol_search with mode="weather" and query="<city>".',
  search_papers: 'Use pharol_paper with action="search".',
  get_paper: 'Use pharol_paper with action="get".',
  get_paper_fulltext: 'Use pharol_paper with action="fulltext".',
  get_citing_papers: 'Use pharol_paper with action="citing".',
  get_referenced_papers: 'Use pharol_paper with action="referenced".',
  openalex_status: 'Use pharol_paper with action="status".',
};

export const SEARX_MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'pharol_search',
    title: 'Pharol Search (Web, News, Code, Science, Media & Instant)',
    description:
      'Unified privacy-focused metasearch mirroring the Pharol CLI. Supports inline !bangs (!news, !gh, !docs, !deepwiki, !pkg, !so, !hn, !paper, !arxiv, !dataset, !img, !vid, !wiki) and inline modifiers (from:today|week|month|year|all, in:portugal|us|uk|..., access:free|open-wire|all, topic:top|technology|science|business, site:, filetype:, intitle:, "exact", -exclude). Returns compact parsedQuery and warnings alongside results. Set mode="suggest" for autocomplete or mode="weather" for forecasts.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description:
            'Search query (or city name for mode="weather"). May be omitted when browsing news headlines (category="news").',
        },
        mode: {
          type: 'string',
          enum: ['search', 'suggest', 'weather'],
          description: 'Execution mode (default: "search").',
        },
        category: {
          type: 'string',
          enum: ['all', 'news', 'code', 'science', 'images', 'videos'],
          description: 'Search vertical category (default: "all").',
        },
        region: {
          type: 'string',
          enum: ['auto', 'global', 'pt-PT', 'pt-BR', 'en-US', 'en-GB', 'es-ES', 'fr-FR', 'de-DE'],
          description: 'Country/language targeting (default: "auto"; inline in:<region> overrides).',
        },
        timeRange: {
          type: 'string',
          enum: ['all', 'day', 'week', 'month', 'year'],
          description: 'Freshness window (default: "all"; inline from:<window> overrides).',
        },
        engines: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional list of engine or wire IDs (e.g. ["duckduckgo", "marginalia"]).',
        },
        page: {
          type: 'integer',
          minimum: 1,
          maximum: 10,
          description: 'Result page from 1 to 10 (default: 1).',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 25,
          description: 'Maximum results to return (default: 15, max: 25).',
        },
        fusion: {
          type: 'string',
          enum: ['rrf', 'consensus', 'weighted', 'recency'],
          description: 'Result fusion algorithm override.',
        },
        strategy: {
          type: 'string',
          enum: ['keyless-first', 'keyed-first', 'keyless-only', 'keyed-only'],
          description: 'Provider tier resolution strategy override for the category AI pool.',
        },
        tier1: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional Tier 1 AI provider IDs for the category AI pool.',
        },
        noAi: {
          type: 'boolean',
          description: 'When true, disables AI search pools for this invocation (zero-AI mode).',
        },
        profile: {
          type: 'string',
          enum: ['balanced', 'zero-ai', 'max-recall'],
          description: 'Named search profile preset overlay.',
        },
        topic: {
          type: 'string',
          enum: ['TOP', 'TECHNOLOGY', 'SCIENCE', 'BUSINESS'],
          description: 'News headline topic when category="news" (inline topic: overrides).',
        },
        access: {
          type: 'string',
          enum: ['free', 'open-wire', 'all'],
          description: 'News source access filter (inline access: overrides).',
        },
      },
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  {
    name: 'pharol_read',
    title: 'Pharol Webpage & Document Reader',
    description:
      'Extract clean readable content from one public HTTP(S) URL (`url`) or a parallel batch (`urls`, up to 5) using direct extraction and keyless-first fallbacks. Supports `maxChars` (default 16000) and `offset` pagination, returning YAML frontmatter with extractor/access/truncation metadata in markdown mode. Rejects non-public/private/loopback URLs and embedded credentials.',
    inputSchema: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'Single public HTTP(S) URL to extract (no embedded credentials or private/loopback hosts).',
        },
        urls: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          maxItems: 5,
          description: 'Optional batch of 1 to 5 public HTTP(S) URLs to read in parallel.',
        },
        format: {
          type: 'string',
          enum: ['markdown', 'text', 'json'],
          description: 'Output format: "markdown" (default, includes YAML metadata frontmatter), "text", or structured "json".',
        },
        maxChars: {
          type: 'integer',
          minimum: 500,
          maximum: 100000,
          description: 'Maximum body characters to return per page for markdown/text output (default: 16000).',
        },
        offset: {
          type: 'integer',
          minimum: 0,
          description: 'Character offset for paginating long articles (default: 0).',
        },
      },
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  {
    name: 'pharol_paper',
    title: 'Pharol Academic Paper & Citation Graph',
    description:
      'Scholarly paper search and OpenAlex citation-graph workflows. Use action="search" for keywords, "get" for DOI/OpenAlex metadata & OA links, "fulltext" for PMC/arXiv HTML text, "citing"/"referenced" for one-hop citation graphs, and "status" for OpenAlex usage metrics.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['search', 'get', 'fulltext', 'citing', 'referenced', 'status'],
          description: 'Paper operation to perform.',
        },
        query: {
          type: 'string',
          description: 'Keyword query (required for action="search").',
        },
        identifier: {
          type: 'string',
          description: 'Exact DOI or OpenAlex work ID/URL (required for get, fulltext, citing, referenced).',
        },
        sources: {
          oneOf: [
            { type: 'string', enum: ['fast', 'fastest', 'all'] },
            {
              type: 'array',
              minItems: 1,
              items: {
                type: 'string',
                enum: [
                  'openalex',
                  'crossref',
                  'arxiv',
                  'pubmed',
                  'europepmc',
                  'semanticscholar',
                  'openaire',
                  'hal',
                  'datacite',
                  'inspire',
                  'core',
                ],
              },
            },
          ],
          description: 'Optional source preset or explicit adapter list for action="search".',
        },
        page: {
          type: 'integer',
          minimum: 1,
          maximum: 5,
          description: 'Page number for action="search" (default: 1).',
        },
        maxResults: {
          type: 'integer',
          minimum: 1,
          maximum: 100,
          description: 'Maximum papers to return (default: 10).',
        },
        maxPages: {
          type: 'integer',
          minimum: 1,
          maximum: 5,
          description: 'Maximum OpenAlex pagination hops for citing/referenced (default: 3).',
        },
      },
      required: ['action'],
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  {
    name: 'pharol_config',
    title: 'Pharol Profile & Status',
    description:
      'Inspect or update the shared Pharol search profile (~/.pharol/config.json) and view redacted provider/cooldown readiness. Mutating actions ("set", "reset") are allowed only over local stdio (pharol mcp) or verified same-origin loopback HTTP. Raw API keys are never accepted or returned; manage keys via `pharol keys` or Settings UI.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['show', 'set', 'reset', 'keys_status', 'capabilities'],
          description: 'Configuration or status action.',
        },
        path: {
          type: 'string',
          description: 'Dot-delimited profile path (required for action="set", e.g. "fusion.method").',
        },
        value: {
          type: 'string',
          description: 'New field value (required for action="set", e.g. "consensus").',
        },
      },
      required: ['action'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
];

export function buildJsonRpcSuccess(id: string | number | null, result: unknown) {
  return {
    jsonrpc: '2.0' as const,
    id,
    result,
  };
}

export function buildJsonRpcError(id: string | number | null, code: number, message: string) {
  return {
    jsonrpc: '2.0' as const,
    id,
    error: { code, message },
  };
}
