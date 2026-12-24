window.__ModuleLoader__.load({
  id: "@leviant-labs/pharol-dsh",
  factory(require) {
    var module = { exports: {} };
    var exports = module.exports;
"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// packages/dsh-plugin/client.jsx
var client_exports = {};
__export(client_exports, {
  apply: () => apply,
  createPharolSettings: () => createPharolSettings,
  inject: () => inject
});
module.exports = __toCommonJS(client_exports);
var import_react = __toESM(require("react"), 1);

// packages/dsh-plugin/provider-catalog.json
var provider_catalog_default = {
  version: 1,
  source: "lib/providers/manifest.ts + lib/search/profile-schema.ts",
  providers: [
    {
      id: "keenable",
      label: "Keenable",
      kind: "ai",
      categories: [
        "all",
        "code",
        "science",
        "news",
        "reader"
      ],
      envKey: "KEENABLE_API_KEY",
      userConfigField: "keenableApiKey",
      supportsKeyless: true,
      supportsKeyed: true,
      engineFamily: "keenable",
      defaultWeight: 1.16,
      rateMeta: {
        keyless: "1,000 req/hr per-IP",
        keyed: "100k req/mo free tier"
      }
    },
    {
      id: "jina-search",
      label: "Jina Search",
      kind: "ai",
      categories: [
        "all",
        "science",
        "images"
      ],
      envKey: "JINA_API_KEY",
      userConfigField: "jinaApiKey",
      capabilityKey: "jina",
      supportsKeyless: false,
      supportsKeyed: true,
      engineFamily: "jina",
      defaultWeight: 1,
      rateMeta: {
        keyed: "10M tokens free tier"
      }
    },
    {
      id: "tavily",
      label: "Tavily",
      kind: "ai",
      categories: [
        "all",
        "reader"
      ],
      envKey: "TAVILY_API_KEY",
      userConfigField: "tavilyApiKey",
      supportsKeyless: true,
      supportsKeyed: true,
      engineFamily: "tavily",
      defaultWeight: 1.2,
      rateMeta: {
        keyless: "REST X-Tavily-Access-Mode: keyless",
        keyed: "1,000 req/mo free tier"
      }
    },
    {
      id: "firecrawl",
      label: "Firecrawl",
      kind: "ai",
      categories: [
        "all",
        "images",
        "reader"
      ],
      envKey: "FIRECRAWL_API_KEY",
      userConfigField: "firecrawlApiKey",
      supportsKeyless: true,
      supportsKeyed: true,
      engineFamily: "firecrawl",
      defaultWeight: 1.16,
      rateMeta: {
        keyless: "Per-IP REST /v2",
        keyed: "500\u20131,000 credits free tier"
      }
    },
    {
      id: "exa",
      label: "Exa",
      kind: "ai",
      categories: [
        "all",
        "code",
        "science",
        "news",
        "reader"
      ],
      envKey: "EXA_API_KEY",
      userConfigField: "exaApiKey",
      supportsKeyless: true,
      supportsKeyed: true,
      engineFamily: "exa",
      defaultWeight: 1.22,
      rateMeta: {
        keyless: "150 req/day <= 2 QPS (pinned tools)",
        keyed: "Free credit tier"
      }
    },
    {
      id: "you",
      label: "You.com",
      kind: "ai",
      categories: [
        "all",
        "reader"
      ],
      envKey: "YOU_API_KEY",
      userConfigField: "youApiKey",
      supportsKeyless: true,
      supportsKeyed: true,
      engineFamily: "you",
      defaultWeight: 1.15,
      rateMeta: {
        keyless: "100 req/day MCP /mcp/free",
        keyed: "Free API credits"
      }
    },
    {
      id: "parallel",
      label: "Parallel",
      kind: "ai",
      categories: [
        "all",
        "code",
        "science",
        "images",
        "reader"
      ],
      envKey: "PARALLEL_API_KEY",
      userConfigField: "parallelApiKey",
      supportsKeyless: true,
      supportsKeyed: true,
      engineFamily: "parallel",
      defaultWeight: 1.2,
      rateMeta: {
        keyless: "Mcp-Session-Id >= 1.5s spacing",
        keyed: "Free API tier"
      }
    },
    {
      id: "tinyfish",
      label: "TinyFish",
      kind: "ai",
      categories: [
        "all",
        "news"
      ],
      envKey: "TINYFISH_API_KEY",
      userConfigField: "tinyfishApiKey",
      supportsKeyless: true,
      supportsKeyed: true,
      engineFamily: "tinyfish",
      defaultWeight: 1.14,
      rateMeta: {
        keyless: "X-TinyFish-Access-Mode: keyless",
        keyed: "Free API tier"
      }
    },
    {
      id: "jina-reader",
      label: "Jina Reader",
      kind: "reader",
      categories: [
        "reader"
      ],
      envKey: "JINA_API_KEY",
      userConfigField: "jinaApiKey",
      capabilityKey: "jina",
      supportsKeyless: true,
      supportsKeyed: true,
      engineFamily: "jina",
      defaultWeight: 1,
      rateMeta: {
        keyless: "20 req/min dedicated r.jina.ai bucket",
        keyed: "500 RPM with JINA_API_KEY"
      }
    },
    {
      id: "duckduckgo",
      label: "DuckDuckGo",
      kind: "web",
      categories: [
        "all",
        "images",
        "videos"
      ],
      supportsKeyless: true,
      supportsKeyed: false,
      engineFamily: "duckduckgo",
      defaultWeight: 1.25,
      rateMeta: {
        keyless: "20 RPM token bucket via firefox144"
      }
    },
    {
      id: "wikipedia",
      label: "Wikipedia",
      kind: "web",
      categories: [
        "all",
        "science",
        "reader"
      ],
      supportsKeyless: true,
      supportsKeyed: false,
      engineFamily: "wikipedia",
      defaultWeight: 1.18,
      rateMeta: {
        keyless: "Open Wikimedia REST API"
      }
    },
    {
      id: "marginalia",
      label: "Marginalia",
      kind: "web",
      categories: [
        "all"
      ],
      envKey: "MARGINALIA_API_KEY",
      userConfigField: "marginaliaApiKey",
      supportsKeyless: true,
      supportsKeyed: true,
      engineFamily: "marginalia",
      defaultWeight: 0.92,
      rateMeta: {
        keyless: "API-Key: public on api2.marginalia-search.com",
        keyed: "Free personal API key"
      }
    },
    {
      id: "github",
      label: "GitHub",
      kind: "code",
      categories: [
        "code",
        "reader"
      ],
      envKey: "GITHUB_TOKEN",
      userConfigField: "githubToken",
      supportsKeyless: true,
      supportsKeyed: true,
      engineFamily: "github",
      defaultWeight: 1.14,
      rateMeta: {
        keyless: "Unauthenticated REST search",
        keyed: "5,000 req/hr with GITHUB_TOKEN"
      }
    },
    {
      id: "stackoverflow",
      label: "Stack Overflow",
      kind: "code",
      categories: [
        "code"
      ],
      supportsKeyless: true,
      supportsKeyed: false,
      engineFamily: "stackoverflow",
      defaultWeight: 1.12,
      rateMeta: {
        keyless: "Stack Exchange v2.3 API"
      }
    },
    {
      id: "grep-app",
      label: "grep.app",
      kind: "code",
      categories: [
        "code"
      ],
      supportsKeyless: true,
      supportsKeyed: false,
      engineFamily: "grep-app",
      defaultWeight: 1.1,
      rateMeta: {
        keyless: "Public JSON API via firefox144"
      }
    },
    {
      id: "context7",
      label: "Context7",
      kind: "code",
      categories: [
        "code"
      ],
      envKey: "CONTEXT7_API_KEY",
      userConfigField: "context7ApiKey",
      supportsKeyless: true,
      supportsKeyed: true,
      engineFamily: "context7",
      defaultWeight: 1.24,
      rateMeta: {
        keyless: "Public REST search",
        keyed: "Free Context7 key"
      }
    },
    {
      id: "deepwiki",
      label: "DeepWiki",
      kind: "code",
      categories: [
        "code",
        "reader"
      ],
      userConfigField: "openDeepWikiUrl",
      supportsKeyless: true,
      supportsKeyed: false,
      engineFamily: "deepwiki",
      defaultWeight: 1.2,
      rateMeta: {
        keyless: "Public DeepWiki MCP / optional OpenDeepWiki URL"
      }
    },
    {
      id: "gitmcp",
      label: "GitMCP",
      kind: "code",
      categories: [
        "code"
      ],
      supportsKeyless: true,
      supportsKeyed: false,
      engineFamily: "gitmcp",
      defaultWeight: 1.22,
      rateMeta: {
        keyless: "0-call deterministic card link"
      }
    },
    {
      id: "npm",
      label: "npm",
      kind: "code",
      categories: [
        "code"
      ],
      supportsKeyless: true,
      supportsKeyed: false,
      engineFamily: "npm",
      defaultWeight: 1.08,
      rateMeta: {
        keyless: "registry.npmjs.org search API"
      }
    },
    {
      id: "crates",
      label: "Crates.io",
      kind: "code",
      categories: [
        "code"
      ],
      supportsKeyless: true,
      supportsKeyed: false,
      engineFamily: "crates",
      defaultWeight: 1.08,
      rateMeta: {
        keyless: "crates.io search API"
      }
    },
    {
      id: "pypi",
      label: "PyPI",
      kind: "code",
      categories: [
        "code"
      ],
      supportsKeyless: true,
      supportsKeyed: false,
      engineFamily: "pypi",
      defaultWeight: 1.08,
      rateMeta: {
        keyless: "PyPI JSON API"
      }
    },
    {
      id: "mdn",
      label: "MDN Web Docs",
      kind: "code",
      categories: [
        "code"
      ],
      supportsKeyless: true,
      supportsKeyed: false,
      engineFamily: "mdn",
      defaultWeight: 1.2,
      rateMeta: {
        keyless: "MDN search API"
      }
    },
    {
      id: "hackernews",
      label: "Hacker News",
      kind: "code",
      categories: [
        "code",
        "news"
      ],
      supportsKeyless: true,
      supportsKeyed: false,
      engineFamily: "hackernews",
      defaultWeight: 0.98,
      rateMeta: {
        keyless: "HN Algolia search API"
      }
    },
    {
      id: "openalex",
      label: "OpenAlex",
      kind: "science",
      categories: [
        "science"
      ],
      envKey: "OPENALEX_API_KEY",
      userConfigField: "openAlexApiKey",
      supportsKeyless: true,
      supportsKeyed: true,
      engineFamily: "openalex",
      defaultWeight: 1.2,
      rateMeta: {
        keyless: "$0.10/day virtual (~100/day)",
        keyed: "$1.00/day free key (~1,000/day)"
      }
    },
    {
      id: "europepmc",
      label: "Europe PMC",
      kind: "science",
      categories: [
        "science"
      ],
      supportsKeyless: true,
      supportsKeyed: false,
      engineFamily: "europepmc",
      defaultWeight: 1.16,
      rateMeta: {
        keyless: "Open REST search"
      }
    },
    {
      id: "crossref",
      label: "CrossRef",
      kind: "science",
      categories: [
        "science"
      ],
      supportsKeyless: true,
      supportsKeyed: false,
      engineFamily: "crossref",
      defaultWeight: 1.05,
      rateMeta: {
        keyless: "Open REST polite pool"
      }
    },
    {
      id: "arxiv",
      label: "arXiv",
      kind: "science",
      categories: [
        "science",
        "reader"
      ],
      supportsKeyless: true,
      supportsKeyed: false,
      engineFamily: "arxiv",
      defaultWeight: 1.12,
      rateMeta: {
        keyless: "Export Atom API (403/429 -> 15 min cooldown)"
      }
    },
    {
      id: "semanticscholar",
      label: "Semantic Scholar",
      kind: "science",
      categories: [
        "science"
      ],
      envKey: "SEMANTIC_SCHOLAR_API_KEY",
      userConfigField: "semanticScholarApiKey",
      supportsKeyless: true,
      supportsKeyed: true,
      engineFamily: "semanticscholar",
      defaultWeight: 1.22,
      rateMeta: {
        keyless: "Signal-gated public REST",
        keyed: "Free API key"
      }
    },
    {
      id: "inspire",
      label: "INSPIRE-HEP",
      kind: "science",
      categories: [
        "science"
      ],
      supportsKeyless: true,
      supportsKeyed: false,
      engineFamily: "inspire",
      defaultWeight: 1.08,
      rateMeta: {
        keyless: "Open physics literature API"
      }
    },
    {
      id: "hal",
      label: "HAL",
      kind: "science",
      categories: [
        "science"
      ],
      supportsKeyless: true,
      supportsKeyed: false,
      engineFamily: "hal",
      defaultWeight: 1.04,
      rateMeta: {
        keyless: "Open French/multilingual archive API"
      }
    },
    {
      id: "pubmed",
      label: "PubMed",
      kind: "science",
      categories: [
        "science"
      ],
      supportsKeyless: true,
      supportsKeyed: false,
      engineFamily: "pubmed",
      defaultWeight: 1.14,
      rateMeta: {
        keyless: "NCBI E-utilities (explicit/search_papers only)"
      }
    },
    {
      id: "openaire",
      label: "OpenAIRE",
      kind: "science",
      categories: [
        "science"
      ],
      supportsKeyless: true,
      supportsKeyed: false,
      engineFamily: "openaire",
      defaultWeight: 1.14,
      rateMeta: {
        keyless: "OpenAIRE Graph API (explicit/search_papers only)"
      }
    },
    {
      id: "datacite",
      label: "DataCite",
      kind: "science",
      categories: [
        "science"
      ],
      supportsKeyless: true,
      supportsKeyed: false,
      engineFamily: "datacite",
      defaultWeight: 1.04,
      rateMeta: {
        keyless: "DataCite REST API (explicit !dataset/search_papers)"
      }
    },
    {
      id: "core",
      label: "CORE",
      kind: "science",
      categories: [
        "science"
      ],
      envKey: "CORE_API_KEY",
      userConfigField: "coreApiKey",
      supportsKeyless: false,
      supportsKeyed: true,
      engineFamily: "core",
      defaultWeight: 1.12,
      rateMeta: {
        keyed: "Free CORE v3 API key"
      }
    },
    {
      id: "google-news",
      label: "Google News",
      kind: "news",
      categories: [
        "all",
        "news"
      ],
      supportsKeyless: true,
      supportsKeyed: false,
      engineFamily: "google-news",
      defaultWeight: 1.1,
      rateMeta: {
        keyless: "Localized RSS + bounded Fbv4je hybrid decode"
      }
    },
    {
      id: "bing-news",
      label: "Bing News",
      kind: "news",
      categories: [
        "all",
        "news"
      ],
      supportsKeyless: true,
      supportsKeyed: false,
      engineFamily: "bing-news-index",
      defaultWeight: 1.1,
      rateMeta: {
        keyless: "Bing News RSS feed"
      }
    },
    {
      id: "duckduckgo-news",
      label: "DuckDuckGo News",
      kind: "news",
      categories: [
        "news"
      ],
      supportsKeyless: true,
      supportsKeyed: false,
      engineFamily: "bing-news-index",
      defaultWeight: 1.12,
      rateMeta: {
        keyless: "DuckDuckGo news endpoint"
      }
    },
    {
      id: "substack",
      label: "Substack",
      kind: "news",
      categories: [
        "news"
      ],
      supportsKeyless: true,
      supportsKeyed: false,
      engineFamily: "substack",
      defaultWeight: 1.1,
      rateMeta: {
        keyless: "Substack search JSON via firefox144"
      }
    },
    {
      id: "openverse",
      label: "Openverse",
      kind: "media",
      categories: [
        "images"
      ],
      supportsKeyless: true,
      supportsKeyed: false,
      engineFamily: "openverse",
      defaultWeight: 1.05,
      rateMeta: {
        keyless: "Openverse CC media API"
      }
    },
    {
      id: "wikimedia",
      label: "Wikimedia Commons",
      kind: "media",
      categories: [
        "images"
      ],
      supportsKeyless: true,
      supportsKeyed: false,
      engineFamily: "wikimedia",
      defaultWeight: 1,
      rateMeta: {
        keyless: "Wikimedia Commons API"
      }
    },
    {
      id: "youtube",
      label: "YouTube",
      kind: "media",
      categories: [
        "videos"
      ],
      supportsKeyless: true,
      supportsKeyed: false,
      engineFamily: "youtube",
      defaultWeight: 1.05,
      rateMeta: {
        keyless: "YouTube public HTML/oEmbed extraction"
      }
    },
    {
      id: "internet-archive",
      label: "Internet Archive",
      kind: "media",
      categories: [
        "videos"
      ],
      supportsKeyless: true,
      supportsKeyed: false,
      engineFamily: "internet-archive",
      defaultWeight: 0.95,
      rateMeta: {
        keyless: "archive.org advancedsearch JSON API"
      }
    }
  ],
  envFields: [
    {
      id: "keenable",
      label: "Keenable",
      userConfigField: "keenableApiKey",
      headerName: "x-pharol-keenable-key",
      envKey: "KEENABLE_API_KEY",
      rateMeta: {
        keyless: "1,000 req/hr per-IP",
        keyed: "100k req/mo free tier"
      }
    },
    {
      id: "jina",
      label: "Jina",
      userConfigField: "jinaApiKey",
      headerName: "x-pharol-jina-key",
      envKey: "JINA_API_KEY",
      rateMeta: {
        keyed: "10M tokens free tier"
      }
    },
    {
      id: "tavily",
      label: "Tavily",
      userConfigField: "tavilyApiKey",
      headerName: "x-pharol-tavily-key",
      envKey: "TAVILY_API_KEY",
      rateMeta: {
        keyless: "REST X-Tavily-Access-Mode: keyless",
        keyed: "1,000 req/mo free tier"
      }
    },
    {
      id: "firecrawl",
      label: "Firecrawl",
      userConfigField: "firecrawlApiKey",
      headerName: "x-pharol-firecrawl-key",
      envKey: "FIRECRAWL_API_KEY",
      rateMeta: {
        keyless: "Per-IP REST /v2",
        keyed: "500\u20131,000 credits free tier"
      }
    },
    {
      id: "exa",
      label: "Exa",
      userConfigField: "exaApiKey",
      headerName: "x-pharol-exa-key",
      envKey: "EXA_API_KEY",
      rateMeta: {
        keyless: "150 req/day <= 2 QPS (pinned tools)",
        keyed: "Free credit tier"
      }
    },
    {
      id: "you",
      label: "You.com",
      userConfigField: "youApiKey",
      headerName: "x-pharol-you-key",
      envKey: "YOU_API_KEY",
      rateMeta: {
        keyless: "100 req/day MCP /mcp/free",
        keyed: "Free API credits"
      }
    },
    {
      id: "parallel",
      label: "Parallel",
      userConfigField: "parallelApiKey",
      headerName: "x-pharol-parallel-key",
      envKey: "PARALLEL_API_KEY",
      rateMeta: {
        keyless: "Mcp-Session-Id >= 1.5s spacing",
        keyed: "Free API tier"
      }
    },
    {
      id: "tinyfish",
      label: "TinyFish",
      userConfigField: "tinyfishApiKey",
      headerName: "x-pharol-tinyfish-key",
      envKey: "TINYFISH_API_KEY",
      rateMeta: {
        keyless: "X-TinyFish-Access-Mode: keyless",
        keyed: "Free API tier"
      }
    },
    {
      id: "marginalia",
      label: "Marginalia",
      userConfigField: "marginaliaApiKey",
      headerName: "x-pharol-marginalia-key",
      envKey: "MARGINALIA_API_KEY",
      rateMeta: {
        keyless: "API-Key: public on api2.marginalia-search.com",
        keyed: "Free personal API key"
      }
    },
    {
      id: "github",
      label: "GitHub",
      userConfigField: "githubToken",
      headerName: "x-pharol-github-token",
      envKey: "GITHUB_TOKEN",
      rateMeta: {
        keyless: "Unauthenticated REST search",
        keyed: "5,000 req/hr with GITHUB_TOKEN"
      }
    },
    {
      id: "context7",
      label: "Context7",
      userConfigField: "context7ApiKey",
      headerName: "x-pharol-context7-key",
      envKey: "CONTEXT7_API_KEY",
      rateMeta: {
        keyless: "Public REST search",
        keyed: "Free Context7 key"
      }
    },
    {
      id: "deepwiki",
      label: "DeepWiki",
      userConfigField: "openDeepWikiUrl",
      headerName: "x-pharol-opendeepwiki-url",
      rateMeta: {
        keyless: "Public DeepWiki MCP / optional OpenDeepWiki URL"
      }
    },
    {
      id: "openalex",
      label: "OpenAlex",
      userConfigField: "openAlexApiKey",
      headerName: "x-pharol-openalex-key",
      envKey: "OPENALEX_API_KEY",
      rateMeta: {
        keyless: "$0.10/day virtual (~100/day)",
        keyed: "$1.00/day free key (~1,000/day)"
      }
    },
    {
      id: "semanticscholar",
      label: "Semantic Scholar",
      userConfigField: "semanticScholarApiKey",
      headerName: "x-pharol-s2-key",
      envKey: "SEMANTIC_SCHOLAR_API_KEY",
      rateMeta: {
        keyless: "Signal-gated public REST",
        keyed: "Free API key"
      }
    },
    {
      id: "core",
      label: "CORE",
      userConfigField: "coreApiKey",
      headerName: "x-pharol-core-key",
      envKey: "CORE_API_KEY",
      rateMeta: {
        keyed: "Free CORE v3 API key"
      }
    }
  ],
  envKeyMap: {
    keenableApiKey: "KEENABLE_API_KEY",
    jinaApiKey: "JINA_API_KEY",
    tavilyApiKey: "TAVILY_API_KEY",
    firecrawlApiKey: "FIRECRAWL_API_KEY",
    exaApiKey: "EXA_API_KEY",
    youApiKey: "YOU_API_KEY",
    parallelApiKey: "PARALLEL_API_KEY",
    tinyfishApiKey: "TINYFISH_API_KEY",
    marginaliaApiKey: "MARGINALIA_API_KEY",
    githubToken: "GITHUB_TOKEN",
    context7ApiKey: "CONTEXT7_API_KEY",
    openAlexApiKey: "OPENALEX_API_KEY",
    semanticScholarApiKey: "SEMANTIC_SCHOLAR_API_KEY",
    coreApiKey: "CORE_API_KEY"
  },
  defaultProfile: {
    version: 1,
    categories: {
      all: {
        activeEngines: [
          "wikipedia",
          "duckduckgo",
          "marginalia",
          "google-news",
          "bing-news"
        ],
        intentGating: true,
        aiPool: {
          slots: 1,
          expandOnCoreFailure: true,
          coreFailureSubstitute: "you",
          strategy: "keyless-first",
          selectionMode: "priority",
          tier1Chain: [
            "keenable",
            "tavily",
            "you"
          ],
          tier2Chain: [
            "keenable",
            "jina-search",
            "tavily",
            "firecrawl",
            "exa",
            "you",
            "parallel",
            "tinyfish"
          ],
          slotDeadlineMs: 4500,
          maxTier1Attempts: 2,
          maxTier2Attempts: 1
        }
      },
      code: {
        activeEngines: [
          "github",
          "stackoverflow",
          "grep-app",
          "context7",
          "npm",
          "crates",
          "pypi",
          "mdn",
          "deepwiki",
          "hackernews"
        ],
        signalGating: true,
        aiPool: {
          slots: 1,
          expandOnCoreFailure: false,
          strategy: "keyless-first",
          selectionMode: "priority",
          tier1Chain: [
            "parallel",
            "exa",
            "keenable"
          ],
          tier2Chain: [
            "parallel",
            "exa",
            "keenable"
          ],
          slotDeadlineMs: 4500,
          maxTier1Attempts: 2,
          maxTier2Attempts: 1
        }
      },
      science: {
        activeEngines: [
          "openalex",
          "europepmc",
          "crossref",
          "arxiv",
          "semanticscholar",
          "inspire",
          "hal"
        ],
        signalGating: true,
        aiPool: {
          slots: 1,
          expandOnCoreFailure: false,
          strategy: "keyless-first",
          selectionMode: "priority",
          tier1Chain: [
            "exa",
            "keenable",
            "parallel"
          ],
          tier2Chain: [
            "exa",
            "keenable",
            "parallel",
            "jina-search"
          ],
          slotDeadlineMs: 4500,
          maxTier1Attempts: 2,
          maxTier2Attempts: 1
        }
      },
      news: {
        activeEngines: [
          "google-news",
          "bing-news",
          "duckduckgo-news",
          "substack"
        ],
        aiPool: {
          slots: 1,
          expandOnCoreFailure: false,
          strategy: "keyless-first",
          selectionMode: "priority",
          tier1Chain: [
            "tinyfish",
            "exa",
            "keenable"
          ],
          tier2Chain: [
            "tinyfish",
            "exa",
            "keenable"
          ],
          slotDeadlineMs: 4500,
          maxTier1Attempts: 2,
          maxTier2Attempts: 1
        }
      },
      images: {
        activeEngines: [
          "openverse",
          "wikimedia"
        ],
        aiPool: {
          slots: 1,
          expandOnCoreFailure: false,
          strategy: "keyless-first",
          selectionMode: "priority",
          tier1Chain: [
            "firecrawl",
            "parallel"
          ],
          tier2Chain: [
            "firecrawl",
            "parallel",
            "jina-search"
          ],
          slotDeadlineMs: 4500,
          maxTier1Attempts: 2,
          maxTier2Attempts: 1
        }
      },
      videos: {
        activeEngines: [
          "youtube",
          "internet-archive"
        ]
      }
    },
    reader: {
      strategy: "keyless-first",
      standardChain: [
        "jina-reader",
        "keenable",
        "firecrawl",
        "tavily",
        "parallel",
        "exa",
        "you"
      ],
      jsCloudflareChain: [
        "jina-reader",
        "firecrawl",
        "tavily",
        "parallel",
        "exa",
        "you"
      ],
      tier2Chain: [
        "jina-reader",
        "firecrawl",
        "keenable",
        "tavily",
        "exa",
        "you",
        "parallel"
      ]
    },
    news: {
      region: "auto",
      googleNewsDecode: "lazy-only",
      maxGoogleNewsDecodes: 6,
      substackSearch: true,
      runOnEmptyQuery: false,
      customFeeds: []
    },
    fusion: {
      method: "rrf",
      rrfK: 60,
      engineWeights: {
        keenable: 1.16,
        "jina-search": 1,
        tavily: 1.2,
        firecrawl: 1.16,
        exa: 1.22,
        you: 1.15,
        parallel: 1.2,
        tinyfish: 1.14,
        "jina-reader": 1,
        duckduckgo: 1.25,
        wikipedia: 1.18,
        marginalia: 0.92,
        github: 1.14,
        stackoverflow: 1.12,
        "grep-app": 1.1,
        context7: 1.24,
        deepwiki: 1.2,
        gitmcp: 1.22,
        npm: 1.08,
        crates: 1.08,
        pypi: 1.08,
        mdn: 1.2,
        hackernews: 0.98,
        openalex: 1.2,
        europepmc: 1.16,
        crossref: 1.05,
        arxiv: 1.12,
        semanticscholar: 1.22,
        inspire: 1.08,
        hal: 1.04,
        pubmed: 1.14,
        openaire: 1.14,
        datacite: 1.04,
        core: 1.12,
        "google-news": 1.1,
        "bing-news": 1.1,
        "duckduckgo-news": 1.12,
        substack: 1.1,
        openverse: 1.05,
        wikimedia: 1,
        youtube: 1.05,
        "internet-archive": 0.95
      },
      engineFamilies: {
        "jina-search": "jina",
        "jina-reader": "jina",
        "bing-news": "bing-news-index",
        "duckduckgo-news": "bing-news-index"
      }
    }
  },
  tools: [
    {
      name: "pharol_search",
      title: "Pharol Search (Web, News, Code, Science, Media & Instant)",
      description: 'Unified privacy-focused metasearch mirroring the Pharol CLI. Supports inline !bangs (!news, !gh, !docs, !deepwiki, !pkg, !so, !hn, !paper, !arxiv, !dataset, !img, !vid, !wiki) and inline modifiers (from:today|week|month|year|all, in:portugal|us|uk|..., access:free|open-wire|all, topic:top|technology|science|business, site:, filetype:, intitle:, "exact", -exclude). Returns compact parsedQuery and warnings alongside results. Set mode="suggest" for autocomplete or mode="weather" for forecasts.',
      inputSchema: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: 'Search query (or city name for mode="weather"). May be omitted when browsing news headlines (category="news").'
          },
          mode: {
            type: "string",
            enum: [
              "search",
              "suggest",
              "weather"
            ],
            description: 'Execution mode (default: "search").'
          },
          category: {
            type: "string",
            enum: [
              "all",
              "news",
              "code",
              "science",
              "images",
              "videos"
            ],
            description: 'Search vertical category (default: "all").'
          },
          region: {
            type: "string",
            enum: [
              "auto",
              "global",
              "pt-PT",
              "pt-BR",
              "en-US",
              "en-GB",
              "es-ES",
              "fr-FR",
              "de-DE"
            ],
            description: 'Country/language targeting (default: "auto"; inline in:<region> overrides).'
          },
          timeRange: {
            type: "string",
            enum: [
              "all",
              "day",
              "week",
              "month",
              "year"
            ],
            description: 'Freshness window (default: "all"; inline from:<window> overrides).'
          },
          engines: {
            type: "array",
            items: {
              type: "string"
            },
            description: 'Optional list of engine or wire IDs (e.g. ["duckduckgo", "marginalia"]).'
          },
          page: {
            type: "integer",
            minimum: 1,
            maximum: 10,
            description: "Result page from 1 to 10 (default: 1)."
          },
          limit: {
            type: "integer",
            minimum: 1,
            maximum: 25,
            description: "Maximum results to return (default: 15, max: 25)."
          },
          fusion: {
            type: "string",
            enum: [
              "rrf",
              "consensus",
              "weighted",
              "recency"
            ],
            description: "Result fusion algorithm override."
          },
          strategy: {
            type: "string",
            enum: [
              "keyless-first",
              "keyed-first",
              "keyless-only",
              "keyed-only"
            ],
            description: "Provider tier resolution strategy override for the category AI pool."
          },
          tier1: {
            type: "array",
            items: {
              type: "string"
            },
            description: "Optional Tier 1 AI provider IDs for the category AI pool."
          },
          noAi: {
            type: "boolean",
            description: "When true, disables AI search pools for this invocation (zero-AI mode)."
          },
          profile: {
            type: "string",
            enum: [
              "balanced",
              "zero-ai",
              "max-recall"
            ],
            description: "Named search profile preset overlay."
          },
          topic: {
            type: "string",
            enum: [
              "TOP",
              "TECHNOLOGY",
              "SCIENCE",
              "BUSINESS"
            ],
            description: 'News headline topic when category="news" (inline topic: overrides).'
          },
          access: {
            type: "string",
            enum: [
              "free",
              "open-wire",
              "all"
            ],
            description: "News source access filter (inline access: overrides)."
          }
        }
      }
    },
    {
      name: "pharol_read",
      title: "Pharol Webpage & Document Reader",
      description: "Extract clean readable content from one public HTTP(S) URL (`url`) or a parallel batch (`urls`, up to 5) using direct extraction and keyless-first fallbacks. Supports `maxChars` (default 16000) and `offset` pagination, returning YAML frontmatter with extractor/access/truncation metadata in markdown mode. Rejects non-public/private/loopback URLs and embedded credentials.",
      inputSchema: {
        type: "object",
        properties: {
          url: {
            type: "string",
            description: "Single public HTTP(S) URL to extract (no embedded credentials or private/loopback hosts)."
          },
          urls: {
            type: "array",
            items: {
              type: "string"
            },
            minItems: 1,
            maxItems: 5,
            description: "Optional batch of 1 to 5 public HTTP(S) URLs to read in parallel."
          },
          format: {
            type: "string",
            enum: [
              "markdown",
              "text",
              "json"
            ],
            description: 'Output format: "markdown" (default, includes YAML metadata frontmatter), "text", or structured "json".'
          },
          maxChars: {
            type: "integer",
            minimum: 500,
            maximum: 1e5,
            description: "Maximum body characters to return per page for markdown/text output (default: 16000)."
          },
          offset: {
            type: "integer",
            minimum: 0,
            description: "Character offset for paginating long articles (default: 0)."
          }
        }
      }
    },
    {
      name: "pharol_paper",
      title: "Pharol Academic Paper & Citation Graph",
      description: 'Scholarly paper search and OpenAlex citation-graph workflows. Use action="search" for keywords, "get" for DOI/OpenAlex metadata & OA links, "fulltext" for PMC/arXiv HTML text, "citing"/"referenced" for one-hop citation graphs, and "status" for OpenAlex usage metrics.',
      inputSchema: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: [
              "search",
              "get",
              "fulltext",
              "citing",
              "referenced",
              "status"
            ],
            description: "Paper operation to perform."
          },
          query: {
            type: "string",
            description: 'Keyword query (required for action="search").'
          },
          identifier: {
            type: "string",
            description: "Exact DOI or OpenAlex work ID/URL (required for get, fulltext, citing, referenced)."
          },
          sources: {
            oneOf: [
              {
                type: "string",
                enum: [
                  "fast",
                  "fastest",
                  "all"
                ]
              },
              {
                type: "array",
                minItems: 1,
                items: {
                  type: "string",
                  enum: [
                    "openalex",
                    "crossref",
                    "arxiv",
                    "pubmed",
                    "europepmc",
                    "semanticscholar",
                    "openaire",
                    "hal",
                    "datacite",
                    "inspire",
                    "core"
                  ]
                }
              }
            ],
            description: 'Optional source preset or explicit adapter list for action="search".'
          },
          page: {
            type: "integer",
            minimum: 1,
            maximum: 5,
            description: 'Page number for action="search" (default: 1).'
          },
          maxResults: {
            type: "integer",
            minimum: 1,
            maximum: 100,
            description: "Maximum papers to return (default: 10)."
          },
          maxPages: {
            type: "integer",
            minimum: 1,
            maximum: 5,
            description: "Maximum OpenAlex pagination hops for citing/referenced (default: 3)."
          }
        },
        required: [
          "action"
        ]
      }
    },
    {
      name: "pharol_config",
      title: "Pharol Profile & Status",
      description: 'Inspect or update the shared Pharol search profile (~/.pharol/config.json) and view redacted provider/cooldown readiness. Mutating actions ("set", "reset") are allowed only over local stdio (pharol mcp) or verified same-origin loopback HTTP. Raw API keys are never accepted or returned; manage keys via `pharol keys` or Settings UI.',
      inputSchema: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: [
              "show",
              "set",
              "reset",
              "keys_status",
              "capabilities"
            ],
            description: "Configuration or status action."
          },
          path: {
            type: "string",
            description: 'Dot-delimited profile path (required for action="set", e.g. "fusion.method").'
          },
          value: {
            type: "string",
            description: 'New field value (required for action="set", e.g. "consensus").'
          }
        },
        required: [
          "action"
        ]
      }
    }
  ],
  options: {
    fusionMethods: [
      "rrf",
      "consensus",
      "weighted",
      "recency"
    ],
    strategies: [
      "keyless-first",
      "keyed-first",
      "keyless-only",
      "keyed-only"
    ],
    selectionModes: [
      "priority",
      "weighted-rotation",
      "round-robin"
    ],
    categories: [
      "all",
      "code",
      "science",
      "news",
      "images",
      "videos"
    ]
  }
};

// packages/dsh-plugin/menu.js
var PROVIDER_IDS = (catalog) => new Set(catalog.providers.map((p) => p.id));
var KEY_FIELDS = /* @__PURE__ */ new Set(["tier1Chain", "tier2Chain", "standardChain", "jsCloudflareChain", "activeEngines"]);
function failure(message) {
  const error = new Error(message);
  error.code = "PHAROL_SETTINGS";
  return error;
}
function clone(value) {
  return JSON.parse(JSON.stringify(value));
}
function assertProfileShape(profile, catalog) {
  if (!profile || typeof profile !== "object" || profile.version !== 1 || !profile.categories || typeof profile.categories !== "object" || !profile.fusion || !profile.reader || !profile.news) {
    throw failure("The search profile is missing required sections");
  }
  for (const category of catalog.options.categories) {
    if (!profile.categories[category] || !Array.isArray(profile.categories[category].activeEngines)) {
      throw failure(`Missing category policy: ${category}`);
    }
  }
  return profile;
}
function applyProfileAction(current, action, catalog) {
  const profile = clone(current);
  const ids = PROVIDER_IDS(catalog);
  if (!action || typeof action.action !== "string") throw failure("Choose a profile action");
  const category = action.category ?? "all";
  if (!catalog.options.categories.includes(category)) throw failure(`Unknown search category: ${category}`);
  const categoryProfile = profile.categories[category];
  if (action.action === "setField" && typeof action.path === "string" && action.path.startsWith("fusion.engineWeights")) {
    throw failure(`Unknown or read-only profile field: ${action.path}`);
  }
  const pool = () => {
    if (!categoryProfile.aiPool) throw failure(`Category ${category} has no AI pool`);
    return categoryProfile.aiPool;
  };
  const providerList = (value, label, eligible = () => true) => {
    if (!Array.isArray(value) || value.some((id) => typeof id !== "string")) {
      throw failure(`${label} must be a list of provider IDs`);
    }
    const out = [];
    for (const raw of value) {
      const id = raw.trim().toLowerCase();
      if (!id) continue;
      const provider = catalog.providers.find((candidate) => candidate.id === id);
      if (!ids.has(id) || !eligible(provider)) {
        throw failure(`Unknown provider in ${label}: ${raw}`);
      }
      if (!out.includes(id)) out.push(id);
    }
    return out;
  };
  const setAtPath = (root, segments, value) => {
    let cursor = root;
    for (let index = 0; index < segments.length - 1; index++) {
      const segment = segments[index];
      const key2 = Array.isArray(cursor) ? Number(segment) : segment;
      if (cursor[key2] === void 0 || cursor[key2] === null || typeof cursor[key2] !== "object") {
        throw failure(`Unknown profile field: ${action.path}`);
      }
      cursor = cursor[key2];
    }
    const last = segments.at(-1);
    const key = Array.isArray(cursor) ? Number(last) : last;
    if (key === void 0 || key === null || cursor[key] === void 0) throw failure(`Unknown profile field: ${action.path}`);
    if (typeof cursor[key] === "number") {
      const value2 = Number(action.value);
      if (!Number.isFinite(value2) || action.value === "" || action.value === null) throw failure(`Must be a number: ${action.path}`);
      if (action.path === "fusion.rrfK" && (value2 < 1 || value2 > 1e3) || action.path.endsWith("slotDeadlineMs") && (value2 < 500 || value2 > 3e4) || action.path.endsWith("maxTier1Attempts") && (value2 < 0 || value2 > 5 || !Number.isInteger(value2)) || action.path.endsWith("maxTier2Attempts") && (value2 < 0 || value2 > 5 || !Number.isInteger(value2)) || action.path.endsWith("slots") && (value2 < 0 || value2 > 5 || !Number.isInteger(value2)) || action.path === "news.maxGoogleNewsDecodes" && (value2 < 0 || value2 > 50 || !Number.isInteger(value2))) {
        throw failure(`Out-of-range value for ${action.path}`);
      }
      cursor[key] = value2;
    } else if (typeof cursor[key] === "boolean") {
      if (typeof action.value !== "boolean") throw failure(`Must be true or false: ${action.path}`);
      cursor[key] = action.value;
    } else if (typeof cursor[key] === "string") {
      if (action.path === "fusion.method" && !catalog.options.fusionMethods.includes(action.value)) throw failure("Unknown fusion method");
      if (action.path.endsWith(".strategy") && !catalog.options.strategies.includes(action.value)) throw failure("Unknown execution strategy");
      if (action.path.endsWith(".selectionMode") && !catalog.options.selectionModes.includes(action.value)) throw failure("Unknown selection mode");
      if (action.path.endsWith(".coreFailureSubstitute") || action.path.endsWith(".paginationFallback")) {
        if (!ids.has(action.value) || providerList([action.value], action.path).length === 0) {
          throw failure(`Unknown provider: ${action.value}`);
        }
      }
      if (action.path === "reader.strategy" && !catalog.options.strategies.includes(action.value)) throw failure("Unknown reader strategy");
      if (action.path === "news.googleNewsDecode" && !["hybrid", "lazy-only", "off"].includes(action.value)) throw failure("Unknown news decode setting");
      if (action.path === "news.region" && !["auto", "global", "pt-PT", "pt-BR", "en-US", "en-GB", "es-ES", "fr-FR", "de-DE"].includes(action.value)) {
        throw failure("Unknown news region");
      }
      cursor[key] = action.value.trim();
    } else throw failure(`Unsupported setting: ${action.path}`);
  };
  switch (action.action) {
    case "setField": {
      if (typeof action.path !== "string" || action.path.includes("..")) throw failure("A profile field is required");
      const segments = action.path.split(".");
      if (segments.some((segment) => segment === "__proto__" || segment === "constructor" || segment === "prototype")) {
        throw failure("Invalid profile field");
      }
      if (KEY_FIELDS.has(segments.at(-1))) throw failure("Use the list actions for provider chains");
      let cursor = profile;
      for (const [index, segment] of segments.entries()) {
        const key = Array.isArray(cursor) ? Number(segment) : segment;
        if (key === void 0 || key === null || !Object.hasOwn(cursor, key)) throw failure(`Unknown or read-only profile field: ${action.path}`);
        if (index === segments.length - 1 && typeof cursor[key] !== "string" && typeof cursor[key] !== "number" && typeof cursor[key] !== "boolean") {
          throw failure(`Unsupported setting: ${action.path}`);
        }
        cursor = cursor[key];
      }
      setAtPath(profile, segments, action.value);
      break;
    }
    case "setProviderEnabled": {
      const id = String(action.provider ?? "").trim().toLowerCase();
      if (!ids.has(id)) throw failure(`Unknown search provider: ${action.provider}`);
      if (!Array.isArray(categoryProfile.activeEngines)) {
        throw failure(`Category ${category} has no configurable direct engines; use its AI pool settings instead`);
      }
      const provider = catalog.providers.find((candidate) => candidate.id === id);
      if (provider.kind === "ai" || !provider.categories.includes(category)) {
        throw failure(`Provider ${id} is not a direct engine for ${category}`);
      }
      const enabled = Boolean(action.enabled);
      if (enabled && !categoryProfile.activeEngines.includes(id)) categoryProfile.activeEngines.push(id);
      if (!enabled) categoryProfile.activeEngines = categoryProfile.activeEngines.filter((entry) => entry !== id);
      break;
    }
    case "setChain": {
      const field = action.field;
      if (!KEY_FIELDS.has(field)) throw failure("Unknown provider chain");
      if (field === "activeEngines") {
        if (!Array.isArray(categoryProfile.activeEngines)) throw failure(`Category ${category} has no configurable direct engines`);
        categoryProfile.activeEngines = providerList(action.value, field, (provider) => provider.kind !== "ai" && provider.categories.includes(category));
      } else if (field === "standardChain" || field === "jsCloudflareChain") {
        profile.reader[field] = providerList(action.value, field, (provider) => provider.categories.includes("reader"));
      } else {
        const target = pool();
        target[field] = providerList(action.value, field, (provider) => provider.kind === "ai" && provider.categories.includes(category));
      }
      break;
    }
    case "resetCategory": {
      profile.categories[category] = clone(catalog.defaultProfile.categories[category]);
      break;
    }
    case "resetReader": {
      profile.reader = clone(catalog.defaultProfile.reader);
      break;
    }
    case "resetFusion": {
      profile.fusion = clone(catalog.defaultProfile.fusion);
      break;
    }
    case "resetProfile": {
      return clone(catalog.defaultProfile);
    }
    default:
      throw failure(`Unknown profile action: ${action.action}`);
  }
  return assertProfileShape(profile, catalog);
}

// packages/dsh-plugin/client.jsx
var NS = "settings.pharol";
var KEYED = provider_catalog_default.envFields.filter((field) => field.envKey);
var AI_PROVIDERS = provider_catalog_default.providers.filter((provider) => provider.kind === "ai");
var BY_FIELD = Object.fromEntries(provider_catalog_default.envFields.map((field) => [field.userConfigField, field]));
var en = {
  nav: "Pharol",
  title: "Pharol search",
  intro: "Configure the providers and retrieval policy used by Pharol for every session. Changes apply to the next tool call.",
  keysTitle: "Provider keys",
  keysHint: "Reuses keys saved in DSH Models and environment variables. Keys are never shown again or sent to the model. An environment key can be overridden here, but only a key stored in DSH can be removed here.",
  keysChecking: "Checking key status\u2026",
  keysReady: "X of Y providers have a key.",
  keysUnavailable: "Key status is unavailable in this DSH profile.",
  keysSaved: "Key saved in DSH. New searches use it immediately.",
  keysRemoved: "Saved key removed. Environment keys can still be used.",
  storeKey: "Set key",
  replaceKey: "Replace",
  removeKey: "Remove",
  cancel: "Cancel",
  save: "Save key",
  stored: "Saved in DSH",
  environment: "Environment",
  configured: "Configured",
  notSet: "Not set",
  keyless: "Keyless available",
  keyPlaceholder: "Paste the provider API key",
  policyTitle: "Search policy",
  policyHint: "Choose a category, then enable its direct engines and AI fallback providers. Provider keys above unlock keyed access.",
  saved: "Saved.",
  readOnly: "This DSH profile does not allow settings changes.",
  engineTitle: "Direct engines",
  engineHint: "Enabled engines run for this category before any AI fallback.",
  aiTitle: "AI search pool",
  aiHint: "Enabled AI providers are tried in chain order. Select which tier each provider belongs to.",
  tier1: "Tier 1",
  tier2: "Tier 2",
  slots: "AI slots",
  disabled: "Disabled",
  strategy: "Key strategy",
  selection: "Pool selection",
  expand: "Expand the pool when core engines fail",
  noPool: "This category uses its direct engines only and has no AI pool.",
  fusionTitle: "Result fusion",
  fusion: "Fusion method",
  readerTitle: "Page reader",
  readerHint: "The reader follows this fallback order when extracting a page.",
  readerStrategy: "Reader key strategy",
  readerChain: "Standard reader chain",
  categoryAll: "All",
  categoryCode: "Code",
  categoryScience: "Science",
  categoryNews: "News",
  categoryImages: "Images",
  categoryVideos: "Videos",
  resetCategory: "Restore current category",
  resetReader: "Restore reader defaults",
  resetConfirmCategory: "Confirm category restore",
  resetConfirmReader: "Confirm reader restore",
  resetConfirmAll: "Confirm full restore",
  resetAll: "Restore all defaults",
  keyStrategy: { "keyless-first": "Keyless first", "keyed-first": "Keyed first", "keyless-only": "Keyless only", "keyed-only": "Keyed only" },
  selectionMode: { priority: "Priority", "weighted-rotation": "Weighted rotation", "round-robin": "Round robin" },
  fusionMethod: { rrf: "Reciprocal rank fusion", consensus: "Consensus", weighted: "Weighted", recency: "Recency" }
};
var CSS = `
.pharol-page { display:flex; flex-direction:column; gap:24px; padding:8px 0; color:var(--dsw-alias-label-primary); font:inherit; min-width:0; }
.pharol-head { display:flex; flex-direction:column; gap:6px; }
.pharol-head h2 { margin:0; font-size:18px; line-height:28px; font-weight:500; }
.pharol-copy { margin:0; color:var(--dsw-alias-label-secondary); font-size:13px; line-height:1.6; }
.pharol-section { display:flex; flex-direction:column; gap:9px; min-width:0; }
.pharol-section h3 { margin:0; font-size:13px; line-height:22px; font-weight:500; }
.pharol-card { min-width:0; border:0.5px solid var(--dsw-alias-border-l2); border-radius:14px; background:var(--dsw-alias-bg-layer-1); overflow:hidden; }
.pharol-row { display:flex; align-items:center; flex-wrap:wrap; gap:8px 12px; padding:11px 14px; border-bottom:0.5px solid var(--dsw-alias-border-l2); min-width:0; }
.pharol-row:last-child { border-bottom:none; }
.pharol-row label, .pharol-inline-label { font-size:13px; line-height:1.45; }
.pharol-grow { flex:1; min-width:140px; }
.pharol-name { display:block; font-size:13px; line-height:1.45; font-weight:500; }
.pharol-env { display:block; font:12px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color:var(--dsw-alias-label-secondary); overflow-wrap:anywhere; }
.pharol-badge { font-size:12px; line-height:18px; border:0.5px solid var(--dsw-alias-border-l2); border-radius:6px; padding:1px 7px; color:var(--dsw-alias-label-secondary); white-space:nowrap; }
.pharol-badge.ok { color:var(--dsw-alias-state-success-primary); }
.pharol-btn, .pharol-select, .pharol-input { font:inherit; color:var(--dsw-alias-label-primary); border:0.5px solid var(--dsw-alias-border-l2); background:var(--dsw-alias-bg-layer-1); border-radius:8px; }
.pharol-btn { font-size:12px; line-height:1.5; min-height:30px; padding:4px 10px; cursor:pointer; white-space:nowrap; }
.pharol-btn:hover:not(:disabled) { background:var(--dsw-alias-bg-layer-2); }
.pharol-btn:disabled, .pharol-select:disabled, .pharol-input:disabled { opacity:.55; cursor:default; }
.pharol-btn.strong { font-weight:600; border-color:var(--dsw-alias-brand-primary); }
.pharol-btn.danger { color:var(--dsw-alias-state-error-primary); }
.pharol-input, .pharol-select { font-size:13px; line-height:1.5; min-height:32px; padding:4px 9px; box-sizing:border-box; max-width:100%; }
.pharol-input { flex:1; min-width:150px; }
.pharol-btn:focus-visible, .pharol-input:focus-visible, .pharol-select:focus-visible, .pharol-chip:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:1px; }
.pharol-keyform { display:flex; flex-wrap:wrap; gap:8px; width:100%; align-items:center; }
.pharol-actions { display:flex; flex-wrap:wrap; gap:6px; align-items:center; }
.pharol-notice { margin:0; padding:8px 12px; border-radius:10px; border:0.5px solid var(--dsw-alias-border-l2); font-size:13px; line-height:1.5; }
.pharol-notice.error { color:var(--dsw-alias-state-error-primary); border-color:var(--dsw-alias-state-error-primary); }
.pharol-notice.ok { color:var(--dsw-alias-state-success-primary); }
.pharol-tabs { display:flex; flex-wrap:wrap; gap:6px; }
.pharol-chip { display:inline-flex; align-items:center; gap:5px; cursor:pointer; border:0.5px solid var(--dsw-alias-border-l2); color:var(--dsw-alias-label-primary); background:transparent; font:inherit; font-size:12px; line-height:1.5; padding:4px 10px; border-radius:8px; }
.pharol-chip:hover:not(:disabled) { background:var(--dsw-alias-bg-layer-2); }
.pharol-chip[aria-pressed="true"], .pharol-chip[aria-selected="true"] { border-color:var(--dsw-alias-brand-primary); background:var(--dsw-alias-bg-layer-2); font-weight:500; }
.pharol-chip:disabled { opacity:.55; cursor:default; }
.pharol-chip .tick { color:var(--dsw-alias-brand-primary); }
.pharol-chips { display:flex; flex-wrap:wrap; gap:6px; padding:12px 14px; }
.pharol-gridhead, .pharol-gridrow { display:grid; grid-template-columns:minmax(100px,1fr) 64px 64px; gap:6px; padding:8px 14px; align-items:center; }
.pharol-gridhead { font-size:12px; color:var(--dsw-alias-label-secondary); border-bottom:0.5px solid var(--dsw-alias-border-l2); }
.pharol-gridhead span:nth-child(n+2), .pharol-gridrow input { justify-self:center; }
.pharol-gridrow { font-size:13px; border-bottom:0.5px solid var(--dsw-alias-border-l2); }
.pharol-gridrow:last-child { border-bottom:none; }
.pharol-gridrow label { display:flex; align-items:center; gap:8px; min-width:0; overflow-wrap:anywhere; }
.pharol-gridrow input { width:16px; height:16px; margin:0; accent-color:var(--dsw-alias-brand-primary); }
.pharol-foot { display:flex; flex-wrap:wrap; gap:8px; padding-top:2px; }
.pharol-note { font-size:12px; line-height:1.5; color:var(--dsw-alias-label-secondary); margin:0 0 8px; padding:0 14px; }
`;
var categoryLabel = (key) => `category${key.charAt(0).toUpperCase()}${key.slice(1)}`;
var readableError = (error) => {
  if (error && typeof error.message === "string" && error.message.trim()) return error.message;
  if (typeof error === "string") return error;
  return "The request was not accepted";
};
var keyDocsUrl = "https://github.com/Leviant-labs/Pharol#optional-provider-keys";
function toggleInList(list, id, enabled) {
  if (enabled) return list.includes(id) ? list : [...list, id];
  return list.filter((item) => item !== id);
}
function createPharolSettings(ctx) {
  const form = ctx.configForms.get("include:pharol");
  const credentials = ctx.remote.credentials;
  const subscribeForm = (listener) => form.subscribe(listener);
  const readForm = () => form.getSnapshot();
  return function PharolSettings() {
    const transparent = (0, import_react.useSyncExternalStore)(subscribeForm, readForm, readForm);
    const [category, setCategory] = (0, import_react.useState)("all");
    const [statuses, setStatuses] = (0, import_react.useState)({});
    const [keyStatusNote, setKeyStatusNote] = (0, import_react.useState)("");
    const [notice, setNotice] = (0, import_react.useState)(null);
    const [busy, setBusy] = (0, import_react.useState)(false);
    const [editing, setEditingKey] = (0, import_react.useState)("");
    const [draft, setDraft] = (0, import_react.useState)("");
    const [armed, setArmed] = (0, import_react.useState)("");
    const refreshKeys = (0, import_react.useCallback)(async () => {
      setDraft("");
      setEditingKey("");
      try {
        const result = await credentials.describe(KEYED.map((field) => field.envKey));
        if (!result.ok) throw new Error(readableError(result.error));
        setStatuses(result.value ?? {});
        setKeyStatusNote("");
      } catch (error) {
        setKeyStatusNote(readableError(error));
      }
    }, []);
    (0, import_react.useEffect)(() => {
      void refreshKeys();
      const disposers = [
        ctx.remote.$on("credentials/reference-updated", () => {
          void refreshKeys();
        }),
        ctx.on("connection/reset", () => {
          void refreshKeys();
        })
      ];
      return () => {
        for (const dispose of disposers) dispose();
      };
    }, [refreshKeys]);
    const profile = transparent?.value?.profile;
    if (!profile || transparent.status === "loading" || transparent.status === "unavailable") {
      return /* @__PURE__ */ import_react.default.createElement("div", { className: "pharol-page" }, /* @__PURE__ */ import_react.default.createElement("style", null, CSS), /* @__PURE__ */ import_react.default.createElement("h2", null, "Pharol search"), /* @__PURE__ */ import_react.default.createElement("p", { className: "pharol-copy" }, transparent.status === "unavailable" ? "The Pharol settings namespace is unavailable in this DSH profile." : en.keysChecking));
    }
    const writable = transparent.writable !== false && transparent.status !== "error";
    const commit = async (action) => {
      setBusy(true);
      setNotice(null);
      try {
        const next = applyProfileAction(profile, action, provider_catalog_default);
        const ok = await form.set("profile", next);
        if (!ok) {
          const after = form.getSnapshot();
          throw new Error(after?.error?.message || "DSH did not accept the settings change");
        }
        setNotice({ kind: "ok", text: en.saved });
        setArmed("");
      } catch (error) {
        setNotice({ kind: "error", text: readableError(error) });
      } finally {
        setBusy(false);
      }
    };
    const setField = (path, value) => commit({ action: "setField", path, value });
    const setEnabled = (provider, enabled) => commit({ action: "setProviderEnabled", category, provider, enabled });
    const setChain = (field, value) => commit({ action: "setChain", category, field, value });
    const pool = profile.categories[category]?.aiPool;
    const activeEngines = profile.categories[category]?.activeEngines ?? [];
    const engines = provider_catalog_default.providers.filter((provider) => provider.kind !== "ai" && provider.kind !== "reader" && provider.categories.includes(category));
    const aiProviders = AI_PROVIDERS.filter((provider) => provider.categories.includes(category));
    const readerProviders = provider_catalog_default.providers.filter((provider) => provider.categories.includes("reader"));
    const configuredCount = KEYED.filter((field) => statuses[field.envKey]?.configured).length;
    const disabled = busy || !writable;
    const reset = (kind) => {
      if (armed !== kind) {
        setArmed(kind);
        return;
      }
      void commit(kind === "all" ? { action: "resetProfile" } : kind === "reader" ? { action: "resetReader" } : { action: "resetCategory", category });
    };
    const saveKey = async (event, field) => {
      event.preventDefault();
      if (!draft.trim()) return;
      setBusy(true);
      setNotice(null);
      try {
        const result = await credentials.set(field.envKey, draft.trim());
        if (!result.ok) throw new Error(readableError(result.error));
        setDraft("");
        setEditingKey("");
        await refreshKeys();
        setNotice({ kind: "ok", text: en.keysSaved });
      } catch (error) {
        setNotice({ kind: "error", text: readableError(error) });
      } finally {
        setBusy(false);
      }
    };
    const removeKey = async (envKey) => {
      setBusy(true);
      setNotice(null);
      try {
        const result = await credentials.unset(envKey);
        if (!result.ok) throw new Error(readableError(result.error));
        await refreshKeys();
        setNotice({ kind: "ok", text: en.keysRemoved });
      } catch (error) {
        setNotice({ kind: "error", text: readableError(error) });
      } finally {
        setBusy(false);
      }
    };
    return /* @__PURE__ */ import_react.default.createElement("div", { className: "pharol-page" }, /* @__PURE__ */ import_react.default.createElement("style", null, CSS), /* @__PURE__ */ import_react.default.createElement("header", { className: "pharol-head" }, /* @__PURE__ */ import_react.default.createElement("h2", null, en.title), /* @__PURE__ */ import_react.default.createElement("p", { className: "pharol-copy" }, en.intro)), !writable && /* @__PURE__ */ import_react.default.createElement("p", { className: "pharol-notice error", role: "status" }, en.readOnly), notice && /* @__PURE__ */ import_react.default.createElement("p", { className: `pharol-notice ${notice.kind}`, role: "status" }, notice.text), /* @__PURE__ */ import_react.default.createElement("section", { className: "pharol-section", "aria-labelledby": "pharol-keys-title" }, /* @__PURE__ */ import_react.default.createElement("h3", { id: "pharol-keys-title" }, en.keysTitle), /* @__PURE__ */ import_react.default.createElement("p", { className: "pharol-copy" }, en.keysHint, " ", /* @__PURE__ */ import_react.default.createElement("a", { href: keyDocsUrl, target: "_blank", rel: "noreferrer", style: { color: "var(--dsw-alias-brand-primary)" } }, "Provider key guide")), /* @__PURE__ */ import_react.default.createElement("p", { className: "pharol-copy", role: "status" }, keyStatusNote ? `${en.keysUnavailable} ${keyStatusNote}` : `${en.keysReady.replace("X", String(configuredCount)).replace("Y", String(KEYED.length))}`, keyStatusNote ? "" : ""), /* @__PURE__ */ import_react.default.createElement("div", { className: "pharol-card" }, KEYED.map((field) => {
      const provider = BY_FIELD[field.userConfigField];
      const info = statuses[field.envKey];
      const state = !info ? en.keysChecking : !info.configured ? provider.supportsKeyless ? en.keyless : en.notSet : info.source === "file" ? en.stored : info.source === "env" ? en.environment : en.configured;
      return /* @__PURE__ */ import_react.default.createElement("div", { className: "pharol-row", key: field.envKey }, /* @__PURE__ */ import_react.default.createElement("div", { className: "pharol-grow" }, /* @__PURE__ */ import_react.default.createElement("span", { className: "pharol-name" }, field.label), /* @__PURE__ */ import_react.default.createElement("code", { className: "pharol-env" }, field.envKey)), /* @__PURE__ */ import_react.default.createElement("span", { className: `pharol-badge ${info?.configured ? "ok" : ""}` }, state), editing === field.envKey ? /* @__PURE__ */ import_react.default.createElement("form", { className: "pharol-keyform", onSubmit: (event) => void saveKey(event, field) }, /* @__PURE__ */ import_react.default.createElement("input", { className: "pharol-input", style: { flexBasis: "210px" }, type: "password", autoComplete: "off", autoFocus: true, spellCheck: false, "aria-label": `${provider.label} API key`, placeholder: en.keyPlaceholder, value: draft, onChange: (event) => setDraft(event.target.value), disabled }), /* @__PURE__ */ import_react.default.createElement("div", { className: "pharol-actions" }, /* @__PURE__ */ import_react.default.createElement("button", { className: "pharol-btn strong", type: "submit", disabled: disabled || !draft.trim() }, en.save), /* @__PURE__ */ import_react.default.createElement("button", { className: "pharol-btn", type: "button", disabled: busy, onClick: () => {
        setEditingKey("");
        setDraft("");
      } }, en.cancel))) : /* @__PURE__ */ import_react.default.createElement("div", { className: "pharol-actions" }, /* @__PURE__ */ import_react.default.createElement("button", { className: "pharol-btn", type: "button", disabled: disabled || busy, onClick: () => {
        setEditingKey(field.envKey);
        setDraft("");
      } }, info?.configured ? en.replaceKey : en.storeKey), info?.configured && info.source === "file" && info.writable !== false && /* @__PURE__ */ import_react.default.createElement("button", { className: "pharol-btn danger", type: "button", disabled, onClick: () => void removeKey(field.envKey) }, en.removeKey)));
    }))), /* @__PURE__ */ import_react.default.createElement("section", { className: "pharol-section", "aria-labelledby": "pharol-policy-title" }, /* @__PURE__ */ import_react.default.createElement("h3", { id: "pharol-policy-title" }, en.policyTitle), /* @__PURE__ */ import_react.default.createElement("p", { className: "pharol-copy" }, en.policyHint), /* @__PURE__ */ import_react.default.createElement("div", { className: "pharol-tabs", role: "tablist", "aria-label": en.policyTitle }, provider_catalog_default.options.categories.map((key) => /* @__PURE__ */ import_react.default.createElement("button", { key, type: "button", role: "tab", className: "pharol-chip", "aria-selected": category === key, onClick: () => {
      setCategory(key);
      setArmed("");
    } }, en[categoryLabel(key)]))), /* @__PURE__ */ import_react.default.createElement("h3", null, en.engineTitle), /* @__PURE__ */ import_react.default.createElement("p", { className: "pharol-copy" }, en.engineHint), /* @__PURE__ */ import_react.default.createElement("div", { className: "pharol-card" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "pharol-chips" }, engines.map((provider) => {
      const on = activeEngines.includes(provider.id);
      return /* @__PURE__ */ import_react.default.createElement("button", { key: provider.id, type: "button", className: "pharol-chip", "aria-pressed": on, disabled, title: provider.rateMeta?.keyless || provider.rateMeta?.keyed || provider.label, onClick: () => void setEnabled(provider.id, !on) }, /* @__PURE__ */ import_react.default.createElement("span", { className: "tick", "aria-hidden": "true" }, on ? "\u2713" : "+"), provider.label);
    }))), /* @__PURE__ */ import_react.default.createElement("h3", null, en.aiTitle), pool ? /* @__PURE__ */ import_react.default.createElement(import_react.default.Fragment, null, /* @__PURE__ */ import_react.default.createElement("p", { className: "pharol-copy" }, en.aiHint), /* @__PURE__ */ import_react.default.createElement("div", { className: "pharol-card" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "pharol-row" }, /* @__PURE__ */ import_react.default.createElement("label", { className: "pharol-inline-label", htmlFor: "pharol-ai-slots" }, en.slots), /* @__PURE__ */ import_react.default.createElement("select", { id: "pharol-ai-slots", className: "pharol-select", value: pool.slots ?? 0, disabled, onChange: (event) => void setField(`categories.${category}.aiPool.slots`, Number(event.target.value)) }, [0, 1, 2, 3, 4, 5].map((count) => /* @__PURE__ */ import_react.default.createElement("option", { key: count, value: count }, count === 0 ? en.disabled : count))), /* @__PURE__ */ import_react.default.createElement("label", { className: "pharol-inline-label", htmlFor: "pharol-ai-strategy" }, en.strategy), /* @__PURE__ */ import_react.default.createElement("select", { id: "pharol-ai-strategy", className: "pharol-select", value: pool.strategy, disabled, onChange: (event) => void setField(`categories.${category}.aiPool.strategy`, event.target.value) }, provider_catalog_default.options.strategies.map((value) => /* @__PURE__ */ import_react.default.createElement("option", { key: value, value }, en.keyStrategy[value]))), /* @__PURE__ */ import_react.default.createElement("label", { className: "pharol-inline-label", htmlFor: "pharol-ai-selection" }, en.selection), /* @__PURE__ */ import_react.default.createElement("select", { id: "pharol-ai-selection", className: "pharol-select", value: pool.selectionMode, disabled, onChange: (event) => void setField(`categories.${category}.aiPool.selectionMode`, event.target.value) }, provider_catalog_default.options.selectionModes.map((value) => /* @__PURE__ */ import_react.default.createElement("option", { key: value, value }, en.selectionMode[value])))), (pool.expandOnCoreFailure !== void 0 || pool.tier1Chain || pool.tier2Chain) && /* @__PURE__ */ import_react.default.createElement("div", { className: "pharol-row" }, pool.expandOnCoreFailure !== void 0 && /* @__PURE__ */ import_react.default.createElement("label", { className: "pharol-inline-label", style: { display: "flex", alignItems: "center", gap: "8px" } }, /* @__PURE__ */ import_react.default.createElement("input", { type: "checkbox", checked: Boolean(pool.expandOnCoreFailure), disabled, style: { accentColor: "var(--dsw-alias-brand-primary)" }, onChange: (event) => void setField(`categories.${category}.aiPool.expandOnCoreFailure`, event.target.checked) }), en.expand)), pool.tier1Chain && pool.tier2Chain && /* @__PURE__ */ import_react.default.createElement(import_react.default.Fragment, null, /* @__PURE__ */ import_react.default.createElement("div", { className: "pharol-gridhead", "aria-hidden": "true" }, /* @__PURE__ */ import_react.default.createElement("span", null, en.aiTitle), /* @__PURE__ */ import_react.default.createElement("span", null, en.tier1), /* @__PURE__ */ import_react.default.createElement("span", null, en.tier2)), aiProviders.map(({ id, label }) => /* @__PURE__ */ import_react.default.createElement("div", { className: "pharol-gridrow", key: id }, /* @__PURE__ */ import_react.default.createElement("span", { id: `pharol-ai-${id}` }, label), /* @__PURE__ */ import_react.default.createElement("input", { type: "checkbox", "aria-labelledby": `pharol-ai-${id}`, "aria-label": `${label}, ${en.tier1}`, checked: pool.tier1Chain.includes(id), disabled, onChange: (event) => void setChain("tier1Chain", toggleInList(pool.tier1Chain, id, event.target.checked)) }), /* @__PURE__ */ import_react.default.createElement("input", { type: "checkbox", "aria-labelledby": `pharol-ai-${id}`, "aria-label": `${label}, ${en.tier2}`, checked: pool.tier2Chain.includes(id), disabled, onChange: (event) => void setChain("tier2Chain", toggleInList(pool.tier2Chain, id, event.target.checked)) })))))) : /* @__PURE__ */ import_react.default.createElement("p", { className: "pharol-copy" }, en.noPool), /* @__PURE__ */ import_react.default.createElement("h3", null, en.fusionTitle), /* @__PURE__ */ import_react.default.createElement("div", { className: "pharol-card" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "pharol-row" }, /* @__PURE__ */ import_react.default.createElement("label", { htmlFor: "pharol-fusion", className: "pharol-inline-label" }, en.fusion), /* @__PURE__ */ import_react.default.createElement("select", { id: "pharol-fusion", className: "pharol-select", value: profile.fusion.method, disabled, onChange: (event) => void setField("fusion.method", event.target.value) }, provider_catalog_default.options.fusionMethods.map((value) => /* @__PURE__ */ import_react.default.createElement("option", { key: value, value }, en.fusionMethod[value]))))), /* @__PURE__ */ import_react.default.createElement("h3", null, en.readerTitle), /* @__PURE__ */ import_react.default.createElement("p", { className: "pharol-copy" }, en.readerHint), /* @__PURE__ */ import_react.default.createElement("div", { className: "pharol-card" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "pharol-row" }, /* @__PURE__ */ import_react.default.createElement("label", { htmlFor: "pharol-reader-strategy", className: "pharol-inline-label" }, en.readerStrategy), /* @__PURE__ */ import_react.default.createElement("select", { id: "pharol-reader-strategy", className: "pharol-select", value: profile.reader.strategy, disabled, onChange: (event) => void setField("reader.strategy", event.target.value) }, provider_catalog_default.options.strategies.map((value) => /* @__PURE__ */ import_react.default.createElement("option", { key: value, value }, en.keyStrategy[value])))), /* @__PURE__ */ import_react.default.createElement("div", { className: "pharol-row", style: { alignItems: "flex-start", flexDirection: "column" } }, /* @__PURE__ */ import_react.default.createElement("span", { className: "pharol-inline-label" }, en.readerChain), /* @__PURE__ */ import_react.default.createElement("div", { className: "pharol-chips", style: { padding: 0 } }, readerProviders.map((provider) => {
      const on = profile.reader.standardChain.includes(provider.id);
      return /* @__PURE__ */ import_react.default.createElement("button", { key: provider.id, type: "button", className: "pharol-chip", "aria-pressed": on, disabled, onClick: () => void setChain("standardChain", toggleInList(profile.reader.standardChain, provider.id, !on)) }, /* @__PURE__ */ import_react.default.createElement("span", { className: "tick", "aria-hidden": "true" }, on ? "\u2713" : "+"), provider.label);
    })))), /* @__PURE__ */ import_react.default.createElement("div", { className: "pharol-foot" }, /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "pharol-btn", disabled, onClick: () => reset("category") }, armed === "category" ? en.resetConfirmCategory : en.resetCategory), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "pharol-btn", disabled, onClick: () => reset("reader") }, armed === "reader" ? en.resetConfirmReader : en.resetReader), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "pharol-btn danger", disabled, onClick: () => reset("all") }, armed === "all" ? en.resetConfirmAll : en.resetAll))));
  };
}
var inject = ["slots", "locale", "remote", "remote.credentials", "configForms"];
function apply(ctx) {
  ctx.effect(() => ctx.locale.register(NS, { en }), "pharol-dsh: locale");
  const t = ctx.locale.bind(NS);
  const PharolSettings = createPharolSettings(ctx);
  const PharolIcon = () => /* @__PURE__ */ import_react.default.createElement("svg", { width: "16", height: "16", viewBox: "0 0 36 36", fill: "none", "aria-hidden": "true" }, /* @__PURE__ */ import_react.default.createElement("path", { d: "M18 4.5 27.5 25H8.5L18 4.5Z", stroke: "currentColor", strokeWidth: "2", strokeLinejoin: "round" }), /* @__PURE__ */ import_react.default.createElement("path", { d: "M18 4.5 24.5 31H11.5L18 4.5Z", stroke: "currentColor", strokeWidth: "2", strokeLinejoin: "round" }), /* @__PURE__ */ import_react.default.createElement("path", { d: "M12.25 17.25h11.5", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round" }), /* @__PURE__ */ import_react.default.createElement("circle", { cx: "18", cy: "11.25", r: "1.8", fill: "currentColor" }));
  ctx.slots.inject("settings.section", () => ctx.slots.register({
    name: "settings.section",
    id: "pharol",
    order: 20,
    label: () => t("nav"),
    locale: NS
  }, PharolSettings));
  ctx.slots.inject("settings.section.icon", () => ctx.slots.register({
    name: "settings.section.icon",
    id: "pharol"
  }, PharolIcon));
}

    return module.exports;
  },
});
