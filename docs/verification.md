# Verification behavior

AQG performs static analysis. Run your test suite separately. See the [CLI guide](cli.md) for explicit exit codes, JSON output, full audits and local reports.

At session start, Pi activates `verify` only when `ctx.cwd` is inside a configured project root or its linked git worktree. When roots overlap, the deepest matching root supplies the project configuration. A verify call or `agent_end` outside the allowlist is skipped.

On a terminal `agent_end` (Pi), a completed Cursor stop, a Claude Code Stop hook, or a Codex Stop hook, the same check runs. Pi skips error, length, and aborted endings so its retry and compaction recovery can proceed first. A passing run lets the agent finish. A failing run returns diagnostics and remediation so the agent continues until the gate passes (within the follow-up budget).

Pi system guidance no longer tells agents to call `verify` after every JavaScript or TypeScript edit; the completion/stop hook already runs the gate. Call `verify` mid-task only when you want earlier feedback.

The TypeScript/JavaScript verification pipeline uses the Oxlint and Fallow policy shipped in this package. Project-local Oxlint, Fallow, or tool config files cannot weaken or disable those rules. Tools run with the project root as `cwd` and do not require a project-local installation of `agent-quality-gate`. Verify stores Oxlint configs under `$AGENT_QUALITY_GATE_HOME/cache/oxlint/`. Each project has a separate directory. Verify removes the temporary auto-fix config after each run. It removes older project-local copies only if they match the current generated config byte for byte.

Fallow keeps generated configs and caches in `.aqg/cache/fallow/`. Verify removes temporary Fallow auto-fix configs from `.aqg/fallow/` after each run.

Verify reuses a generated config when its inputs and file contents match a versioned SHA-256 fingerprint in `$AGENT_QUALITY_GATE_HOME/cache/verify-configs/`. A missing or invalid fingerprint triggers regeneration. Verify prepares the duplicate detection config only when that check runs. Temporary configs and diagnostics are never reused.

Verify checks the SHA-256 hash of each managed file first. The build records this hash in the preset manifest. For JavaScript and TypeScript, it also records `syntaxHash`, a SHA-256 hash of the normalized syntax tree and comments. Source presets without hashes use the original file as the reference.

If the bytes differ, AQG parses the project file and compares its syntax hash with the packaged hash. It parses identical copies in the project and its example directory only once per check. Project formatters can change indentation, line breaks, string quotes, and optional semicolons. Changes to values, types, or statement order still fail verification. Other file formats require an exact match.

Verify reports missing or modified files and leaves project destinations untouched. It refreshes reference examples under `.aqg/<preset>/` and preserves equivalent JavaScript and TypeScript formatting there. Files marked `exampleOnly` have no required project destination.

Required `package.json` dependencies and `ignoreScripts` entries are checked read-only; mismatches are reported without installing or editing dependencies. Declared dependencies and devDependencies must also be installed before verification. An exact declared dependency version at or above the manifest's primary `version` is accepted. A dependency's optional `compatibleVersions` lists additional concrete versions accepted by project ranges or below that minimum. Preset preflights and tool checks run as part of verification. Verify also merges preset Oxlint plugins/rules into the packaged policy (manifest `phase: boundaries` vs `lint` controls ordering), and activates the shipped `baseline` by default. The project owner can disable or replace it in global configuration, without disabling the packaged Oxlint/Fallow policy.

Verification can change project files through configured auto-fixes. The database presets also restore edits/deletions of committed migrations in both the index and working tree and save the discarded diff to `.aqg/restored-migration.diff`.

## Verify pipeline

Preflight validates configured projects, dependency requirements, managed files, preset preflights, and generates the Oxlint config. Requested auto-fixes run next. A shared Fallow run produces cycle, boundary, hygiene, and complexity results. If cycles fail, verification returns before the read-only Oxlint run or preset tool checks start.

If cycles pass, Oxlint and preset checks run alongside selection of the already-produced Fallow results. Hygiene's duplicate search is a separate Fallow run and starts only when its other hygiene checks pass. The result is selected by precedence, not by execution order:

1. Oxlint virtual groups other than `lint` (default order: `boundaries`, `contracts`, `ui`, `e2e`; boundary rules are subdivided by plugin priority).
2. Preset findings not assigned to an Oxlint group.
3. Fallow `boundary-violation` findings.
4. Oxlint `lint` findings.
5. Fallow hygiene findings, then complexity findings.

The default Oxlint order is `boundaries`, `contracts`, `lint`, `ui`, `e2e`; the list above places `lint` separately because its findings are reported after Fallow boundaries. `verify.lintGroups` and `verify.boundaryPluginPriority` in global config can change the Oxlint group and boundary-plugin order. The default boundary-plugin priority is `module-placement` → `config` → `database` → `database-sqlite` → `playwright`, with unknown plugins after those, alphabetically.

Read-only Oxlint analysis runs once; diagnostics are split into virtual groups, and only the highest-priority failing group is reported. Enabling Oxlint auto-fix adds a preceding `--fix` invocation. Findings in later groups are deferred (`verify: deferred: N` on stderr) until higher-priority findings are cleared. Fallow hygiene's duplicate search is a separate run, launched only when its other hygiene checks pass; test/production clone findings are derived from that run. Type-aware Oxlint uses `tsrs --lint` and has a 120s timeout — `hint:type-aware-timeout — .aqg/hints/type-aware-timeout.md` on expiry. Set `AGENT_QUALITY_GATE_VERIFY_TIMING=1` to append `verify-timing:` phase timings to stderr. Released builds use the tool versions pinned by AQG. Run `aqg doctor` in a configured project to check the tools required by that project.

AQG runs the installed `agent-ui-inventory` executable once if `uiInventory: true` or `playwright-scenarios` is active. Missing executables, invalid reports and process errors block verification. AQG checks the [Playwright test links](cli.md#ui-inventory) and reports missing tests in the `e2e` group. See [native analyzer installation](installation.md#native-analyzer).

The scanner reads source files directly.

## Test implementation integrity

Baseline rejects substitution of imported project implementations in tests (`aqg/no-production-test-substitution`). External packages and builtins remain available as controlled boundaries; unresolved module replacement targets fail closed. The database preset no longer permits spies on DAO namespaces. Playwright interception requires explicit external origins in trusted `presets.playwright.externalMockOrigins`; the default list is empty.

After Fallow's other hygiene checks succeed, verify checks for duplicate code, including tests. Only clone groups spanning test and production code produce `test-production-copy` findings.

The `baseline` preset also compares test blocks while ignoring string and number values. It keeps identifier names and reports additional matches as `code-duplication` errors. Production comparisons keep their original settings. Both passes skip test-only groups when every block is at most five lines long. Set `AQG_INCLUDE_SHORT_TEST_DUPLICATES=1` to include those groups. Review the assertions before merging cases.

## Settle/stop follow-up

- Follow-up budget is **3 attempts** (`QUALITY_GATE_FOLLOW_UP_BUDGET`); the final allowed follow-up tells the agent to report any remaining blocker to the user. Claude Code and Codex attempts are tracked per session under `$AGENT_QUALITY_GATE_HOME/<harness>/stop-attempts/`; Pi tracks attempts in memory and Cursor uses its `loop_count`.
- Follow-up is skipped when the last assistant turn asked the user a question: Pi `ask_user`, Cursor `AskQuestion`, Claude Code `AskUserQuestion`, Codex `ask_user_question` or `request_user_input`.
- Codex can run verification without `transcript_path`. It can check for a question only when it can read the transcript.
- Core gate failure messages are limited to 5 lines; the remaining output is written to `.aqg/aqg-verify-failure.log`. Pi's explicit `verify` tool appends a retry-guidance line after that message.
- Preset remediation documents are written to `.aqg/hints/presets/<preset>/<hint-id>.md`; built-in hints such as `type-aware-timeout` use `.aqg/hints/<hint-id>.md`.
- Agents receive `verify: unavailable` for internal failures. AQG writes the latest internal error to `$AGENT_QUALITY_GATE_HOME/aqg-internal-failure.log`. Keep the AQG home outside the workspace. Separate OS permissions are necessary to prevent an agent from reading owner files.
- On the first internal failure in a Claude Code or Codex session, the Stop hook asks the agent to report that verification could not complete. A subsequent internal failure lets the agent finish without another notice. The violation budget applies only to violations. A passing run resets the notice and the budget.
- Verify appends compact run stats by default to `~/.agent-quality-gate/stats/verify-runs.jsonl` (or `$AGENT_QUALITY_GATE_HOME/stats/verify-runs.jsonl`), including runs when no project is configured. Records contain `t`, `r`, `ms`, `path`, and optional `c`, `b`, `l`, `h`, `x`, `pr`, `ws`: Fallow cycles, Fallow boundaries, Oxlint, Fallow hygiene, Fallow complexity, presets, and workspace-root source (`mr` MCP root, `hc` host cwd, `pc` process cwd), respectively. `r` is `0` ok, `1` fail, `-1` skipped/unconfigured.
- Full agent-facing verify text is written under `~/.agent-quality-gate/agent-run-logs/` by default. Set `verify.agentRunLogs: false` in global config to disable these text dumps without disabling compact JSONL run stats.

## Development verification

Local `bun run verify` is this repository's development-only self-verify (`system/scripts/self-verify/self-verify.ts`); it is not included in the released package. It verifies this repo with the packaged Oxlint and Fallow policy and runs preset isolation, package, and pack verification checks (no unit tests). Use `bun run verify:cwd -- <cwd>` to run the same quality-gate path as the MCP/stop-hook tools against any project listed in `~/.agent-quality-gate/config.yaml` (or `AGENT_QUALITY_GATE_HOME/config.yaml`). Use `bun run test` (`system/scripts/self-test/self-test.ts`) for repository and pack unit tests. Use `bun run test:release` to build and install the release archive and check preset combinations with their minimum dependencies. CI and local release builds run this step separately. Run pack integration tests separately with `bun run test -- --integration` (requires a container runtime). `bun self-aqg` runs formatting, self-verification, unit tests, and integration tests.

## Node.js and Jest

AQG's runtime is separate from the project runtime. Keep installing and testing a Node.js project with its existing package manager. Setting `testRunner: jest` changes the static checks and globals for Jest files; verify does not execute Jest or Bun tests. Bun is still required when running AQG from source or through Pi, and is embedded in standalone releases.

## Optional preset repositories

Import `applyConfiguredRule`, `OxlintRuleSetting` and the check helpers from `agent-quality-gate/shared/preset` in `gate-config.ts` and `check.ts`.
This keeps the verification pipeline and the native parser loader out of the preset bundles.

Optional preset repositories (for example `aqg-presets`) can import `executeVerify`, `writeVerifyStreams`, `parsePresetManifest`, `oxlintRuleIdsFromManifest`, and `runLocalPresetSteps` from `agent-quality-gate/shared/verify`, and shared AST helpers from `agent-quality-gate/shared/oxlint`, to run baseline Oxlint and Fallow against their TypeScript check modules without listing the repo in global config. Compose a `VerifyRequest` (entries, ignorePatterns, includePaths, lintOverrides, baselinePreset, testRunner, presets, and other fields) and call `executeVerify` directly.

## Audit AQG's own tests

`bun run verify` applies the repository rules to tests. Each shipped preset checks its tests with the rules for that package. Fallow compares tests across packages. AQG self-verification includes test blocks of five lines or fewer. The test-quality plugin checks repeated cases and trivial assertions in unit and integration tests. Every static error fails verification. Keep unit tests in memory. Name tests that need a real filesystem, child process or database with the suffix `.integration.test.ts`. Local integration tests run during `bun run test`. The PostgreSQL suite uses `bun run test -- --integration`.

Use `bun run test:quality --lint-only` for a static report without running tests. Run `bun run test:quality --json` for all static findings and observed operation counts per package. This command runs the ordinary Bun suites sequentially. Install the package dependencies first. The default report includes existing findings. Add `--strict` to fail on any finding or measured operation. Both commands exclude mutation testing.

For a mutation review of the configuration rules, start with one batch. Add `--allow-dirty` to the run if you intend to check local edits. See [test quality](cli.md#test-quality) for the other options.

```sh
cd presets/config
bun ../../system/distribution/cli.ts test-quality mutations oxlint --plan
bun ../../system/distribution/cli.ts test-quality mutations oxlint --batch 1
```
