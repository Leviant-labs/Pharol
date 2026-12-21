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

Most engines work keylessly. Optional provider keys live in one **shared
vault** (`~/.pharol/credentials.enc`) read by the CLI, the MCP server, and
the web app alike — save a key once with `pharol keys set <provider> <value>`
(or `pharol keys import-env`) and every surface picks it up. Never pass raw
keys through MCP arguments or prompts.

## Contents

| Path | What it is |
|---|---|
| `plugin.json` | Antigravity plugin manifest (`name: pharol`, v0.2.0, 3 suggested prompts) |
| `mcp_config.json` | Stdio MCP registration (`npx -y @leviant-labs/pharol-cli mcp`) |
| `rules/AGENTS.md` | Always-on rule: use the 4 tools efficiently, prefer operators/open access, cite URLs, never leak keys |
| `skills/pharol/SKILL.md` | Model skill: tool decision table, `!news from:today in:portugal` examples, policy flags, read/paper workflows, secret safety |
| `skills/pharol/references/operators-and-engines.md` | Every bang/alias, inline operator and provider ID (drift-tested against `lib/`) |
| `plugin.test.ts` | Node test: manifest allowlist, prompts, MCP config, skill frontmatter/tools, bang/provider drift |

## Global CLI (any terminal)

```sh
npm install -g @leviant-labs/pharol-cli
pharol --version
pharol search --json "!news from:today in:portugal governo"
pharol read --format markdown https://en.wikipedia.org/wiki/Lisbon
pharol paper citing 10.1038/nature12373 --json
pharol keys list --json
pharol config show
```

Requires Node `>=20.18.1`. Full flag/command reference: the CLI's own
`README.md` (`packages/cli/README.md` in the repo; `pharol --help` in the
terminal). License: **AGPL-3.0-or-later**.

## Antigravity

Install this folder as a plugin (its `plugin.json` declares only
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
pharol keys set tavily <KEY>   # your terminal only; never via MCP/chat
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
