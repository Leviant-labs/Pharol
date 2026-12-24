# Pharol plugin & skill bundle

Pharol Search for AI clients: a local stdio MCP server with **four compact
tools** — `pharol_search`, `pharol_read`, `pharol_paper`, `pharol_config` —
plus an Antigravity-compatible plugin manifest, an always-on agent rule, and a
universal `pharol` skill (`SKILL.md` + operators/engines reference) that
teaches any model the same search syntax and citation workflows.

The server is just the published CLI:

```sh
npx -y @leviant-labs/pharol-cli mcp
```

Using **DeepSeek Harness**? Stage a native DSH bundle instead: `node
packages/cli/dist/cli.js plugin install dsh --target <dir>` from this checkout
(or `pharol plugin install dsh --target <dir>` after the CLI is republished), then add that folder in **Settings → Plugins → Add
plugin → local directory**. The [DSH bundle README](../dsh-plugin/README.md)
explains its **Settings → Pharol** provider/key/page and the inherited DSH keys.

Most engines work keylessly. Optional provider keys live in one **shared
vault** (`~/.pharol/credentials.enc`) read by the CLI, the MCP server, and
the web app alike — save a key once with `pharol keys set <provider>`
(hidden prompt or `--stdin`; never a secret in argv) or
`pharol keys import-env`, and every surface picks it up. Never pass raw
keys through MCP arguments or prompts.

In v0.2.1, `pharol_read` can batch-read 1..5 URLs (`urls: [...]`) and page
through long pages with `maxChars` (default `16000`) / `offset`, returning
YAML frontmatter (`extractor`, `access`, `accessBlocked`, `chars`,
`truncated`, `nextOffset`) on Markdown output; `pharol_search` echoes
`parsedQuery` and `warnings` so agents can verify how a query was
understood.

## Contents

| Path | What it is |
|---|---|
| `plugin.json` | Antigravity plugin manifest (`name: pharol`, v0.3.0, 3 suggested prompts) |
| `mcp_config.json` | Stdio MCP registration (`npx -y @leviant-labs/pharol-cli mcp`) |
| `rules/AGENTS.md` | Always-on rule: use the 4 tools efficiently, prefer operators/open access, cite URLs, never leak keys |
| `skills/pharol/SKILL.md` | Model skill: tool decision table, `!news from:today in:portugal` examples, policy flags, read/paper workflows, secret safety |
| `skills/pharol/references/operators-and-engines.md` | Every bang/alias, inline operator and provider ID (drift-tested against `lib/`) |
| `plugin.test.ts` | Node test: manifest allowlist, prompts, MCP config, skill frontmatter/tools, bang/provider drift |

## Global CLI (any terminal)

```sh
npm install -g @leviant-labs/pharol-cli
pharol --version
pharol plugin install antigravity   # or: claude | opencode | cursor
pharol plugin print-config          # MCP config snippet for manual setup
pharol search --json "!news from:today in:portugal governo"
pharol read --format markdown https://en.wikipedia.org/wiki/Lisbon
pharol read --max-chars 8000 --offset 16000 https://example.org/long-page
pharol paper citing 10.1038/nature12373 --json
pharol keys list --json
pharol config show
```

Requires Node `>=20.18.1`. Full flag/command reference: the CLI's own
`README.md` (`packages/cli/README.md` in the repo; `pharol --help` in the
terminal). License: **AGPL-3.0-or-later**.

## One-command install (v0.3.0)

With the CLI installed, `pharol plugin install antigravity|claude|opencode|cursor`
wires the bundled plugin (MCP registration + skill/rules where supported)
into that host for you — or run `pharol plugin print-config` and paste the
printed stdio snippet (`npx -y @leviant-labs/pharol-cli mcp`) into the host
settings yourself. Restart the client afterwards so the four tools appear.
The manual host sections below remain the fallback/reference.

## Antigravity

Install this folder as a plugin (or use `pharol plugin install antigravity`); its `plugin.json` declares only
Antigravity-supported fields). The skill in `skills/pharol/` and the rule in
`rules/AGENTS.md` load automatically; `mcp_config.json` registers the
`pharol` stdio server so `pharol_search` / `pharol_read` / `pharol_paper` /
`pharol_config` appear as tools. No server URL or API key goes into the
manifest — the server reads the shared vault locally.

## Claude Code / Claude Desktop

Use the same stdio registration. Claude Code (project or user scope):

```sh
claude mcp add pharol -- npx -y @leviant-labs/pharol-cli mcp
```

Claude Desktop — merge into `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "pharol": { "command": "npx", "args": ["-y", "@leviant-labs/pharol-cli", "mcp"] }
  }
}
```

Then copy/adapt `skills/pharol/` as a Claude skill (or point the agent at
`SKILL.md`) and `rules/AGENTS.md` as project instructions (`CLAUDE.md` /
`.claude/rules/`) so the model learns bangs, operators and the secret-safety
rule.

## OpenCode

Register the server in `opencode.json` (project) or
`~/.config/opencode/opencode.json` (global):

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "pharol": {
      "type": "local",
      "command": ["npx", "-y", "@leviant-labs/pharol-cli", "mcp"],
      "enabled": true
    }
  }
}
```

The pharol skill triggers on search/news/docs/paper intents via its
description; keep `skills/pharol/` on the skills path (or next to
`OPENCODE` project config) so `!news from:today in:portugal`-style guidance
is available.

## Cursor

Add the MCP server in Cursor Settings → MCP (or `.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "pharol": { "command": "npx", "args": ["-y", "@leviant-labs/pharol-cli", "mcp"] }
  }
}
```

Copy `rules/AGENTS.md` into `.cursor/rules/pharol.mdc` (always-apply) and
`skills/pharol/` into skills so Agent uses operators, open-access filters,
and citation workflows out of the box.

## Shared vault sync

CLI, MCP server, Antigravity plugin hosts, and the web app all resolve
credentials from `~/.pharol/` (`credentials.enc` + `config.json`, overridable
with `PHAROL_DATA_DIR` / `PHAROL_CONFIG_PATH`). Manage them in one place:

```sh
pharol keys list --json        # masked status only — never raw secrets
pharol keys set tavily         # hidden prompt (or --stdin); never argv, MCP, or chat
pharol keys import-env         # *-API-key env vars → vault
pharol config show             # fusion.method & active engines
```

`PHAROL_CREDENTIAL_STORE_MODE=auto|local|cookie-only` selects the store
(`auto` default; `cookie-only` never writes the local vault). On Windows the
vault relies on per-user NTFS ACLs on `%USERPROFILE%\.pharol` — keep that
folder private to your account (see the CLI README trust-boundary note).

## Verify the bundle

```sh
node --import tsx --test packages/plugin/plugin.test.ts
```

Checks the manifest allowlist, 3 suggested prompts, MCP stdio config, skill
frontmatter + 4 tool names, and zero drift between the skill reference and
`BANG_SHORTCUTS` / `PROVIDER_MANIFEST` in `lib/`.
