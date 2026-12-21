# Pharol tools — always-on usage rule

When current web information, documentation, news, media, or academic papers
could improve the answer, use the Pharol MCP tools:

- `pharol_search` — metasearch. Prefer inline operators over verbose flags:
  `!news from:today in:portugal access:open-wire` for fresh local news,
  `!docs` / `!gh` / `!pkg` for code, `!paper` / `!arxiv` / `!dataset` for
  science, `!img` / `!vid` for media, plus `site:`, `filetype:`/`ext:`,
  `intitle:`, `"exact phrase"`, `-exclude`, `region:`/`lang:`, `topic:`.
  Set policy per call only when needed (`fusion`, `strategy`, `noAi`,
  `profile`, `tier1`, `engines`); otherwise inherit `pharol_config` defaults.
- `pharol_read` — read the actual page (Markdown) before asserting what a
  search snippet claims. Verify facts in the extracted text.
- `pharol_paper` — scholarly search by topic, exact DOI/OpenAlex resolution
  (`get`), open-access `fulltext`, and one-hop `citing` / `referenced`
  citation-graph walks. Titles are not identifiers — resolve first.
- `pharol_config` (`show`) — check `fusion.method` and active engines before
  debugging surprising results; check `engineHealth` before declaring
  "no results" (error/timeout/cooldown ≠ empty web).

Efficiency & quality rules:

1. Search once with the right bang/operators instead of many generic
   queries; narrow with `site:`/`intitle:`/`-exclude` rather than re-asking.
2. Prefer open-access sources: news `access:free` or `access:open-wire`,
   papers via `pharol_paper` OA links/fulltext. Say plainly when text is
   paywalled or unavailable instead of paraphrasing a snippet as fact.
3. Cite URLs. Every factual claim taken from search/reader/paper results —
   headlines, docs, DOIs, numbers — needs its source URL in the reply.
4. Never pass raw API keys, tokens, or secrets through MCP arguments,
   queries, or prompts. Keys live in the local vault (`pharol keys`) and are
   read by the server process; if a key is missing, instruct the user to run
   `pharol keys set <provider> <value>` themselves and continue keylessly.
5. Respect truncation signals (`engineHealth`, paper `truncated`/
   `stop_reason`, reader `accessBlocked`): report partial coverage honestly
   and offer the natural next hop (read the page, walk citing papers).
