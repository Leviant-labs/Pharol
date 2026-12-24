# Pharol for DeepSeek Harness

Pharol is now a native DeepSeek Harness (DSH) bundle as well as a skill and
stdio MCP server for other clients. The bundle brings:

- **Pharol's shared skill**, available as `/pharol` and to the agent when relevant.
- **The four existing Pharol tools**: web/news/code/science/media search, page
  reading, academic papers and citation graphs, and Pharol provider status/config.
  DSH does not create a separate search implementation.
- **Settings → Pharol** in the DSH Web or Desktop UI: configure provider keys,
  direct engines, the AI search pool, result fusion and page-reader policy.

## Install in DeepSeek Harness

DSH **0.3.0-rc.5 or newer in the 0.3 line** is required. From a Pharol checkout,
run `npm run build:dsh` (or use the already built `packages/dsh-plugin` folder).
From this checkout, stage the bundle with:

```sh
node packages/cli/dist/cli.js plugin install dsh --target ./pharol-dsh-plugin
```

That copies a self-contained bundle folder — no npm install, no workspace
`node_modules`, and no DSH packages need to be installed by the user. Then open
**Settings → Plugins → Add plugin → local directory** in DSH and select that
folder. Enable **Pharol**, then open **Settings → Pharol** in the settings sidebar.
The same installer is available as `pharol plugin install dsh` once this CLI
build is published; the globally installed 0.3.0 release predates that command.
In the running Desktop profile used for verification, the bundle was installed
with the built-in `plugin_manager` and its enable result was `applied`.

The installer copies the folder and does **not** edit a DSH profile. A bundle
installed this way does not need to be enabled twice. After a rebuild of the
checkout, use `plugin_manager set_plugin enabled:true` on `include:pharol` to
reload it, or restart DSH; ordinary users do not need this step.

## Provider keys and inheritance

Open **Settings → Pharol** and use **Set key** on any row. The form writes to
the DSH credential store; it shows only key status and source, never a saved key.
Rows labelled **Environment** come from a key already available to DSH (including
its launch environment or a project `.env`). **Saved in DSH** rows are read from
the DSH Models credential store. It removes only DSH-store entries; it never
deletes or edits an environment variable. Saving a key in DSH overrides an
environment key of the same name. Keyless access remains available for the
providers that support it.

When DSH mounts Pharol, the host resolves the current value for each provider
key it supports and passes a `credential:` template to DSH's official MCP client.
DSH resolves those templates for the stdio child process and scrubs raw secrets
from plugin config and diagnostic surfaces. Provider keys never enter a prompt,
a tool argument, this bundle's files, or the search-profile file. Rotating or
removing a key in DSH replaces the MCP connection so later searches use the
fresh credentials.

Keys already stored in the existing Pharol encrypted vault continue to work for
any provider not supplied by the inherited DSH/environment value. Use the
Pharol CLI's `pharol keys` commands for that vault. DSH Settings manages DSH-store
and inherited environment keys; it does not import or delete the Pharol vault.

## Search policy and tools

The **Search policy** section edits the profile used by this DSH plugin:

- toggle **direct engines** for all, code, science, news, images, and videos;
- enable AI providers and assign them to Tier 1 / Tier 2, or change AI slots,
  key strategy, pool selection and expansion on core failure;
- choose the **fusion method**, **reader key strategy**, and standard reader chain;
- restore one category, the reader, or all defaults. Restores need confirmation.

Writes use DSH's native configuration form and are persisted in the profile.
The bundle mirrors that profile to `~/.dsh/pharol/config.json` and passes it as
`PHAROL_CONFIG_PATH` to its MCP child. The existing `pharol_config` tool can
also inspect or change that DSH profile over local stdio, as it can with the
CLI's own config. This plugin's settings page is the user-facing editor; like
any MCP tool, an agent may call `pharol_config` directly. A profile copied here
does not overwrite the existing `~/.pharol/config.json` that the Pharol web app
reads. DSH key status uses DSH's own store; the existing Pharol vault still
appears to the CLI as before. Changes made through the MCP `pharol_config` tool
are not reflected back into the DSH configuration page unless you also update
it there.

The tools appear in DSH with the official MCP prefix:
`mcp__pharol__pharol_search`, `mcp__pharol__pharol_read`,
`mcp__pharol__pharol_paper`, `mcp__pharol__pharol_config`.
The bundled skill explains this mapping and reuses the shared Pharol usage guide.

Pharol optionally uses the installed `pharol` CLI if it is version 0.3 or newer;
otherwise DSH uses `npx -y @leviant-labs/pharol-cli mcp`. No API key is stored in
either launch configuration. A local build can be selected through the plugin's
`cliEntry` config. DSH processes launch the CLI through its Node runtime when
using a local entry, which also supports running from a packaged Desktop installation.

## Scope and requirements

- The native bridge requires DSH's `mcpClientHost` with `ctx.mcpClientHost`,
  provided by DSH's MCP client plugin. That plugin is mounted in the complete
  Desktop and Web configurations used here; a minimal composition that omits
  MCP support will report that host integration is unavailable.
- DSH **Settings → Pharol** is a native client-registered settings page for
  this plugin. Its slot registration and tools were verified live in DSH Desktop.
  The UI code is bundled locally against baseline React and uses DSH theme tokens.
- This checkout defines version `0.3.0`, but it has not been published to the
  DSH marketplace or npm. Do not treat a
  remote marketplace listing as available until it is released there.
- Web fetch and search calls send queries to the chosen Pharol providers as
  described in the shared skill. Provider availability, quotas and terms vary;
  some keyless engines can be in cooldown. A partial result is reported as such.

Shared skill assets come from `packages/plugin/skills/pharol/`; run
`node scripts/sync-dsh-assets.mjs` after changing them. Rebuild artifacts after
editing sources with `npm run build:dsh`. The generated provider catalog is a
projection of the root manifest and profile schema, and a drift test checks it.

Licensed under AGPL-3.0-or-later.
