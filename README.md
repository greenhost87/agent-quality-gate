<p align="center">
  <img src="https://raw.githubusercontent.com/greenhost87/agent-quality-gate/main/.github/readme-banner.jpg" alt="Agent Quality Gate banner" width="100%">
</p>

# Agent quality gate (AQG)

[![CI](https://github.com/greenhost87/agent-quality-gate/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/greenhost87/agent-quality-gate/actions/workflows/ci.yml)
[![GitHub Release](https://img.shields.io/github/v/release/greenhost87/agent-quality-gate)](https://github.com/greenhost87/agent-quality-gate/releases/latest)
[![License](https://img.shields.io/github/license/greenhost87/agent-quality-gate)](LICENSE)
![CodeRabbit Pull Request Reviews](https://img.shields.io/coderabbit/prs/github/greenhost87/agent-quality-gate?utm_source=oss&utm_medium=github&utm_campaign=greenhost87%2Fagent-quality-gate&labelColor=171717&color=FF570A&link=https%3A%2F%2Fcoderabbit.ai&label=CodeRabbit+Reviews)

**Catch mistakes before your coding agent finishes.**

AQG checks JavaScript and TypeScript projects. It can detect when an agent replaces production code in a test or copies the implementation into an assertion. The Stop hook sends violations back to the agent for correction.

[Watch the 21-second Codex demo](docs/media/aqg-demo.mp4) · [Run the test substitution demo](docs/cli.md#test-integrity-demo) · [Install AQG](docs/installation.md)

### First check

AQG 3 requires a clean installation when switching from AQG 2. See [Installing AQG 3](docs/installation.md#installing-aqg-3) before you run the installer.

After installation, run these commands from your project root.

```bash
aqg="$HOME/.agent-quality-gate/install/aqg"
"$aqg" init
"$aqg" doctor
"$aqg" report --last 7d
```

The installer connects your agent. Review the project settings before you confirm registration. AQG stores the policy outside your project. Run your own test suite separately.

[CLI guide](docs/cli.md) · [Adopt AQG in an existing project](docs/cli.md#existing-projects) · [GitHub Actions example](docs/aqg-check.yml)

Run `aqg inventory /path/to/project` to list static JSX interactions. [Require Playwright tests](docs/cli.md#ui-inventory) for these interactions with the optional `uiInventory` project setting.

## Requirements

- macOS or Linux on ARM64 or x64. Windows is not supported.
- The standalone executable includes Bun. The first `aqg install` downloads pinned versions of Fallow, Oxlint and tsrs from npm and [agent-ui-inventory](https://github.com/greenhost87/agent-ui-inventory) from GitHub Releases. AQG checks their digests and versions. Verification then works offline. Cursor, Claude Code and Codex require no separate Bun or Node installation.
- AQG source development and the Pi host require Bun 1.4.0 or newer. The checked project can continue to use Node.js and its existing package manager and test command.

## Trust boundary

Gate policy lives outside the checked repository so an agent cannot disable or weaken it through ordinary project edits.

| Zone                                                                            | Who writes it                                | What the agent can change                                                      |
| ------------------------------------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------ |
| `~/.agent-quality-gate/config.yaml` (or `$AGENT_QUALITY_GATE_HOME/config.yaml`) | human / install                              | nothing                                                                        |
| Target repository                                                               | agent                                        | application code, not gate policy                                              |
| Managed preset destinations                                                     | human copies from `.aqg/<preset>/…` examples | managed-file verification reports missing/drifted files and refreshes examples |
| Project-local Oxlint / Fallow / tool config                                     | agent                                        | cannot weaken or disable shipped rules                                         |

Adoption is: a human edits gate config once (roots, entries, and presets); the agent keeps code inside the project's preset contracts.

Verification can edit project files when `autoFix.oxlint` or `autoFix.fallow` is enabled in global config. The database presets also restore edits/deletions of committed migrations and save the discarded diff under `.aqg/restored-migration.diff`.

## Supported harnesses

- [Pi](https://github.com/earendil-works/pi): extension registering a `verify` tool and re-running the gate at `agent_end`. Pi must run under Bun.
- Cursor: MCP `verify` tool plus a stop hook.
- Claude Code: MCP `verify` tool plus a Stop command hook.
- Codex: MCP `verify` tool plus a Stop command hook.

All harnesses share `~/.agent-quality-gate/config.yaml`.

## Get started

1. Install the extension/package for your harness using the [installation guide](docs/installation.md).
2. Run `aqg init` or add your project root, entries, and presets to `~/.agent-quality-gate/config.yaml`. The installer and Pi's first session create this file from the shipped template when it is missing.
3. See the [configuration reference](docs/configuration.md) for supported fields and shipped presets.

For details on gate behavior and verification results, see the [verification guide](docs/verification.md).

## Development

```bash
bun install --frozen-lockfile
bun run fmt
bun run verify
bun run verify:cwd -- /absolute/path/to/configured/project
bun run test
bun run test:quality  # inspect tests and measure direct operations by package
bun run test:release  # builds and installs the archive in a temporary project
bun run test -- --integration  # requires a container runtime
bun self-aqg
```

Install a specific release from a source checkout:

```bash
bun ./system/install/cli.ts --version 3.0.1
```

Optional preset repositories can use the [shared verification API](docs/verification.md#optional-preset-repositories).

## License

MIT. See [LICENSE](LICENSE).
