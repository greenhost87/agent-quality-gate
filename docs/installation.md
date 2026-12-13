# Installation

## Installing AQG 3

AQG 3 does not upgrade version 2 installations in place. The installer accepts a new directory, an empty directory or a validated AQG 3.x installation. The same major version is required for `--version` and `--wire-only`.

If you used AQG 2, back up your AQG home and the settings for your agent integrations. Move the old installation out of the installation directory. Remove the old AQG MCP server and Stop hooks from the integrations you use. Keep unrelated entries. Then install the version 3 executable as described below.

Review your global config before you enable verification. AQG 3 does not convert it. Put each preset's options in `presets.<name>`. Replace the separate `presetConfig` section. Move `module-placement` to `presets.layout.placement` and `packages` to `presets.layout.packages`.

Remove `intrinsicInteractions`, `lifecycleCallbacks` and `actionCompatibility` from the top level of each project and from `projectDefaults`. The CLI rejects the configuration if a project has any of these fields. Check [the configuration examples](configuration.md). Run `aqg doctor` and `aqg verify` in each project.

## Setup and global config

After installation, run `~/.agent-quality-gate/install/aqg init` in your project. See the [CLI guide](cli.md) for automatic detection and verification.

The installer creates `~/.agent-quality-gate/config.yaml` (or `$AGENT_QUALITY_GATE_HOME/config.yaml`) from the shipped template if it is missing, preserving an existing config. Pi also creates it on its first session. Add your project root, entries, and presets before checking a project. See the [configuration reference](configuration.md).

## Build a standalone executable with extra presets

Run these commands from the AQG repository. The default executable includes all shipped presets.
Use `--embed-preset` for each additional trusted preset. A name selects `presets/<name>`.
Use an absolute path or a path starting with `./` or `../` for other directories.

```bash
bun run build:release
bun run build:standalone --embed-preset my-team --embed-preset /work/presets/my-ui
```

Include all required presets in the same build. The build rejects duplicate names, missing dependencies and cycles.
Preset sources can run build scripts. Keep artifacts with private presets out of public releases.

The executable embeds the manifests for all presets in the build.
It loads the shipped `gate-config` and `check` modules from bytecode when a project activates the preset.
Extra presets load their modules from the extracted runtime so they can resolve files relative to the module.
The runtime also contains the JavaScript modules for clients that use Bun, the Oxlint plugins and the managed files.
An embedded preset takes precedence over a preset with the same name under `$AGENT_QUALITY_GATE_HOME/presets`.
Rebuild the executable to update embedded presets. Other installed presets still load from disk.
The project configuration selects which presets to activate.

## Pi

```bash
pi install git:github.com/greenhost87/agent-quality-gate
```

The Pi extension uses Bun APIs, so its Pi host must run under Bun. If your installed `pi` command launches Node, run its CLI entry point with Bun, for example with a zsh wrapper:

```zsh
pi() {
  bun --bun ~/.bun/install/global/node_modules/@earendil-works/pi-coding-agent/dist/cli.js "$@"
}
```

Adjust the `cli.js` path for your installation. Ensure the `pi` command used to register and run the extension invokes Bun.

## Cursor, Claude Code, and Codex

The MCP tool is `verify` with empty input. If the client does not advertise Roots, AQG uses the host-provided cwd when available, otherwise the MCP process cwd. If it does, AQG requires exactly one local file root; multiple or invalid roots expose no tool. The resolved path must match a configured project root or its corresponding root in a linked git worktree; a subdirectory alone does not expose the MCP tool.

- **Cursor:** the stop hook may return a `followup_message` until the gate passes or the follow-up budget is exhausted.
- **Claude Code:** on a failing Stop run, the hook continues the session with `hookSpecificOutput.additionalContext` until the gate passes or the follow-up budget is exhausted. Wiring writes `~/.claude.json` and `~/.claude/settings.json` only when `~/.claude` already exists.
- **Codex:** on a failing Stop run, the hook continues with `decision: "block"` and a `reason` until the gate passes or the follow-up budget is exhausted. Wiring writes `~/.codex/config.toml` and `~/.codex/hooks.json` only when `~/.codex` already exists.

Download the executable for your machine and `SHA256SUMS` from the [latest release](https://github.com/greenhost87/agent-quality-gate/releases/latest):

| Platform            | Executable name              |
| ------------------- | ---------------------------- |
| macOS Apple Silicon | `aqg-<version>-darwin-arm64` |
| macOS Intel         | `aqg-<version>-darwin-x64`   |
| Linux ARM64         | `aqg-<version>-linux-arm64`  |
| Linux x64           | `aqg-<version>-linux-x64`    |

For example, after downloading version 3.0.2 for macOS Apple Silicon:

```bash
grep '  aqg-3.0.2-darwin-arm64$' SHA256SUMS | shasum -a 256 --check
chmod +x aqg-3.0.2-darwin-arm64
mv aqg-3.0.2-darwin-arm64 aqg
./aqg install --cursor --claude --codex
```

The executable contains Bun, AQG bytecode, configs and presets. On first launch, AQG verifies its embedded resources and extracts them into `~/.agent-quality-gate/runtime/<content-hash>`. Later launches reuse this directory. Set `AGENT_QUALITY_GATE_HOME` to change the base directory for the runtime, tools and installation.

The first `aqg install` needs access to npm and GitHub Releases. AQG checks the Fallow, Oxlint and tsrs archives from `https://registry.npmjs.org` against the SHA-512 digests in the build's `bun.lock`. It downloads [agent-ui-inventory v0.1.0](https://github.com/greenhost87/agent-ui-inventory/releases/tag/v0.1.0) for the current platform. It checks the binary against the SHA-256 digest embedded in AQG before running it.

AQG checks each tool's version and stores the tools under `$AGENT_QUALITY_GATE_HOME/tools/<name>/<version>/<platform>`. The default home is `~/.agent-quality-gate`. The standalone installer needs no separate Bun, Node, npm, Cargo or `tar`.

Run `aqg install` again to repair missing or damaged tools. A complete cache allows offline reinstallation. The `--wire-only` option skips tool installation. Verification uses the installed tools offline. After copying the executable to another machine, run `aqg install` there before verification.

Use a dedicated directory for `aqg install --prefix` and `aqg extract`. AQG can create the directory or replace an empty directory or a validated AQG installation. It rejects symbolic links and unexpected top-level files. Updates replace the entire installation tree. Keep personal files outside it.

The platform archive `agent-quality-gate-<version>-<platform>.tar.gz` contains only `package/aqg`. The source installer uses `aqg extract` to unpack the distribution and install the same tools. AQG validates the package before replacing `~/.agent-quality-gate/install` and wiring the selected integrations. Linux builds require glibc compatible with Ubuntu 24.04. Alpine and musl are unsupported. Pi requires a Bun host.

Run verification directly with `~/.agent-quality-gate/install/aqg verify` from a configured project. MCP and Stop hooks use the same executable. To download and install a later release, use `aqg install --version <version>`; this requires `tar` and access to GitHub Releases. Without `--version`, `aqg install` installs the distribution it is running from.

From a source checkout, the Bun CLI can download the latest platform archive:

```bash
bun ./system/install/cli.ts
```

The download is checked against the release's `SHA256SUMS` before installation. The extracted executable downloads any missing analyzers from the npm registry. Installing from a source checkout also syncs optional presets found in its `presets/` directory into the AQG home.

From a source checkout:

```bash
bun ./system/install/cli.ts local   # verify, test, integration, build, then install from this tree
bun ./system/install/cli.ts         # download latest release + wire
```

Run `aqg install --pi` to connect Pi. To use AQG as a Bun library, run `aqg extract <directory>` with the standalone executable. This unpacks the package and installs the required tools without configuring editor integrations.

The `local` and `preset` subcommands belong to the source-checkout CLI.

Harness selection:

- no `--pi` / `--cursor` / `--claude` / `--codex`: all (non-TTY), or an interactive prompt (TTY)
- `--pi` and/or `--cursor` and/or `--claude` and/or `--codex`: only the listed harnesses
- `--wire-only`: wire harnesses into an existing prefix; do not download or rebuild
- if `~/.pi`, `~/.cursor`, `~/.claude`, or `~/.codex` is missing, that harness is skipped (directories are not created)

```bash
bun ./system/install/cli.ts --pi
bun ./system/install/cli.ts --pi --cursor --claude --codex
bun ./system/install/cli.ts --version 3.0.2
bun ./system/install/cli.ts --prefix /tmp/aqg-install
bun ./system/install/cli.ts --wire-only --cursor
```

Cursor wiring uses `aqg mcp` and `aqg stop-hook cursor`. It updates `~/.cursor/mcp.json` and the agent-quality-gate stop hook in `~/.cursor/hooks.json` only when `~/.cursor` already exists.

Claude Code wiring uses `aqg mcp` and `aqg stop-hook claude`. It merges the `agent-quality-gate` stdio MCP server into `~/.claude.json` and a Stop command hook plus `mcp__agent-quality-gate__verify` on `permissions.allow` into `~/.claude/settings.json` only when `~/.claude` already exists.

Codex wiring uses `aqg mcp` and `aqg stop-hook codex`. It merges the `agent-quality-gate` stdio MCP server into `~/.codex/config.toml` and a Stop command hook into `~/.codex/hooks.json` only when `~/.codex` already exists.

## Native analyzer

AQG uses the installed `agent-ui-inventory` executable for `uiInventory: true` or the `playwright-scenarios` preset. The `playwright` preset works without this tool. To disable scenario coverage in an existing project, set `enabled: false` under its scenario preset. This also overrides inherited scenario settings. Keep `playwright` for standard checks.

```yaml
presets:
  playwright: {}
  playwright-scenarios:
    enabled: false
```

This disables the scenario rules, managed helper and analyzer for that project. An explicit `playwright-scenarios: {}` still activates the preset unless it inherits `enabled: false`.

Run `aqg install` to restore the scanner if it is missing or damaged. To use a development build, set `AQG_UI_INVENTORY_PATH` to its absolute path in the environment that launches AQG. This override takes priority at runtime. The installer only validates the managed binary. See [UI inventory](cli.md#ui-inventory).

## Optional subagent checks

Run `aqg install --wire-only --claude --codex --subagents` to add `SubagentStop` to the selected integrations. The default installation wires `Stop`. Each subagent has its own retry budget. Subagent checks skip Oxlint and Fallow fixes. They still run preset checks against the current files. Parallel agents can see each other's unfinished edits. The parent still runs its final check.

The installer updates the command, arguments and timeouts in the Codex MCP server table. It preserves unrelated keys, table order and surrounding comments. Invalid TOML stops installation before the file is written. Installed Stop hooks and MCP tool calls allow 300 seconds. Each type-aware Oxlint invocation allows 120 seconds.
