# AQG command line

Use the installed executable. The examples assume its directory is on PATH.

## Register a project

Run `aqg install` before the first verification. For an isolated CI job, set `AGENT_QUALITY_GATE_HOME` and run `aqg extract "$AGENT_QUALITY_GATE_HOME/install"`. This installs the analyzers without configuring editor integrations. The first download requires network access. Use an empty directory or an existing AQG installation.

Run `aqg init --dry-run` in the project directory. In a Git checkout, AQG uses the main checkout as `root` and the current subdirectory as `scope`. Run the same command in a linked worktree to register the project for all checkouts. Entry paths are relative to the project directory.

AQG checks common entry filenames and direct dependencies for Next.js, Jest, Vitest and Playwright. It detects a Vite module script declared in `index.html`. If no common entry exists, it looks for a single Nest module in the current package up to two directories deep. If it detects an entry for the current project, it also checks for one nested Vite app. Use `aqg init --entry src/api.ts src/worker.ts` to specify the full entry list. The scenario and database presets require manual selection.

Review the proposed project. Run `aqg init` to confirm it or use `--yes` for unattended registration. AQG preserves existing projects and comments in a standard YAML block list. It refuses to register an existing project twice. The first verification can report required dependencies or managed files. Registration persists if verification fails. Check [verification side effects](verification.md) before you start.

Run `aqg doctor` to inspect the resolved root, active presets, tool versions, local integration configuration markers and the latest run. A marker indicates a configuration entry. It cannot confirm that a running editor loaded it.

If configuration validation fails, `aqg doctor` reports the YAML field path and the reason. AQG also records these details in `aqg-internal-failure.log` in the AQG home directory. Verification gives agents a general configuration error.

## Results

Use `aqg verify --cwd /work/monorepo --json` from an orchestrator. Use `aqg audit --cwd /work/monorepo --json` for all groups. Both resolve the same [package scopes](configuration.md#node-package-in-a-monorepo) as automatic verification.

`aqg verify` selects the first failing group. `aqg audit` collects all groups after preflight. It also checks duplicates when hygiene findings exist. Audit disables Oxlint and Fallow fixes. Database presets can still restore migrations. Both commands support `--json`. Parse the single stdout object. Use `status`, `exitCode`, `message` and the optional `diagnostics` array.

| Code | Status         | Meaning                                           |
| ---- | -------------- | ------------------------------------------------- |
| 0    | passed         | Verification passed                               |
| 1    | violations     | Fix reported issues or project prerequisites      |
| 2    | invalid_config | Check YAML, project settings or the debt snapshot |
| 3    | internal_error | Check tool installation and failure details       |
| 4    | unconfigured   | Register the project                              |

Automatic integrations still skip unregistered projects. Use `aqg explain aqg/no-production-test-substitution` for guidance. AQG looks up bundled rule providers. Some rules have specific examples. Other rules use the analyzer diagnostic.

## Existing projects

1. Run `aqg audit` and review all findings.
2. Run `aqg debt snapshot` in an interactive terminal. Confirm the replacement only after review.
3. Run `aqg verify --new-only --json` to see new diagnostics, the known count and the resolved count.

AQG stores diagnostic hashes under `$AGENT_QUALITY_GATE_HOME/debt/` or `~/.agent-quality-gate/debt/`. It matches the exact project root, producer, rule, severity, message and locations. Moving a line can produce a new finding. A snapshot retains resolved entries until you replace it. The comparison never updates the snapshot. Preflight and tool errors block comparison. Hooks and normal verification still enforce all checks. Restrict write access to the AQG home if agents can run shell commands. Interactive confirmation alone cannot enforce an operating system access boundary.

## Local history

`aqg report --last 7d --json` reads local statistics for the current project. Counts include repeated findings. Timing percentiles exclude skipped runs. The report uses the underlying analysis result before debt comparison. New records include rule IDs and a hashed session identifier for Codex and Claude Stop hooks. Recovery counts estimate consecutive failures followed by a passing Stop check in the same session and time window. They cannot establish who fixed the code. A fourth failure exhausts the three retries. Older records contribute timing and result counts.

## Test integrity demo

Run `bash docs/test-integrity-demo.sh "$HOME/.agent-quality-gate/install/aqg"` from the source checkout with Bun installed. The demo creates a temporary project and a separate AQG home. A mock hides a pricing error. AQG flags the substitution. Removing the mock exposes a failing test. The script corrects the implementation and runs both checks again.

## GitHub Actions

Copy [aqg-check.yml](aqg-check.yml) into the target repository under `.github/workflows/` after the pinned release is available. Set the repository variable `AQG_LINUX_X64_SHA256` to its verified Linux x64 digest. Adjust the dependency step and entry list. The example runs on pull requests and writes a summary. Keep the workflow and policy under owner review.

## UI inventory

Run `aqg inventory [directory]` with the standalone executable. The default directory is the current directory. This read-only command works without registration. The command uses the `agent-ui-inventory` binary installed by `aqg install`. Run the installer again if the scanner is missing. To use your own build, set `AQG_UI_INVENTORY_PATH` to its absolute path.

For separate source checkouts in the same parent directory, run the following commands from the AQG checkout.

```sh
(cd ../agent-ui-inventory && cargo build --locked --release)
export AQG_UI_INVENTORY_PATH="$(cd ../agent-ui-inventory && pwd)/target/release/agent-ui-inventory"
bun system/distribution/cli.ts inventory /path/to/app
```

The JSON report has `schemaVersion`, a source file count in `files`, and an `interactions` array. Each row gives the ID, relative file path, one-based line and column, component, interaction, attribute or implicit source, and optional literal text. A parse failure stops the scan with an error. The command does not write a partial inventory.

The scanner reads TSX and JSX. It skips tests, stories, hidden directories, common output directories and symlinks. It lists native controls, selected component names and roles, explicit event properties and supported literal factory calls. It keeps conditional, hidden and disabled controls. It does not evaluate conditions, follow routes, resolve arbitrary spreads or trace callbacks. A shared control and its callers can produce separate rows in different files. Custom components with no recognized interaction can be missed.

To require tests, set `uiInventory: true` on the project or enable the `playwright-scenarios` preset. If both are enabled, AQG runs the executable once. Keep `e2e` in a custom `verify.lintGroups` list. Run `aqg audit --json` to see all missing links. The rule is `aqg/missing-playwright-test`. Use the reported tag in a test title. For example, a reader must not see the administrator's Delete button.

```ts
import { expect, test } from '@playwright/test';

test('reader cannot delete a project @aqg:0123456789abcdef0123', async ({ page }) => {
  await page.goto('/projects');
  await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete' })).toHaveCount(0);
});
```

Replace the example ID with the actual ID. Use a reader session for this example. Choose the user, action and expected result for each case. One test can have multiple space-separated tags. Moving a control to another line preserves its ID. Changing its file, enclosing function, tag, action, identifying attribute, text or position among identical controls can change the ID.

AQG reads `*.pw.*` and `*.spec.*` files under `tests/e2e` (or the configured `scenarioDirectory`) with extensions `ts`, `tsx`, `js` or `jsx`. Use a named `test` import from `@playwright/test`, a literal string title and a nonempty inline callback. Direct calls and calls within `test.describe` are supported. Comments, `test.skip(...)`, custom test wrappers and old `covers` strings do not link tests. AQG checks the link only. Run Playwright separately to check the behavior.

## Test quality

Enable the optional `test-quality` preset for static checks during `aqg verify`. Include test files in the verification scope. A project can opt in with this configuration.

```yaml
projects:
  - root: /work/shop
    entries: [src/index.ts]
    testRunner: vitest
    presets: [test-quality]
```

The [static checks](../presets/test-quality/README.md) run Oxlint and Fallow without executing tests or mutations. Fallow reports low-signal tests as warnings. In the AQG repository, run `bun run test:quality --lint-only` for the static report. Add `--json` for structured output or `--strict` to fail on any finding.

The following commands run project code in the current package. Run them in a trusted checkout. They work independently of project registration. They do not run during automatic verification.

### Measure direct operations

```sh
aqg test-quality run --runner bun tests/unit
aqg test-quality run --runner vitest --suite integration tests/integration
aqg test-quality run --runner bun --report-only --json tests > previous.json
aqg test-quality run --runner bun --baseline previous.json tests
```

Select test paths explicitly when a package mixes suites. The suite sets the limits. It does not filter files. The default `unit` suite allows zero measured operations. The `integration` suite prohibits installs. The `release` suite prohibits container launches. A baseline replaces the defaults with the counts from a trusted run of the same runner, suite and ordered paths. Generate it on the base revision. Keep it outside the proposed changes.

AQG uses Bun on PATH or Node with the project's Vitest. The preload records direct calls in test workers. Counts include process launches, recognized installs, write calls, distinct string destinations per worker, directory creation calls, network calls and recognized Docker or Podman start commands. A call can fail. Counts exclude the contents of a recursive copy, operations inside child processes, native calls and uninstrumented APIs. The measurements do not indicate physical disk writes. Compare runs with the same worker configuration.

An overrun returns a nonzero exit code. `--report-only` permits overruns. Runner failures and missing instrumentation still fail.

### Review test overlap

Start with a plan. It lists targets without running tests. Select one batch to get feedback on that group.

```sh
aqg test-quality mutations src --plan
aqg test-quality mutations src --batch 1
aqg test-quality mutations src --batch 2
aqg test-quality mutations src --base origin/main --plan --batch-size 3
aqg test-quality mutations src --base origin/main --batch 1 --batch-size 3
```

By default each batch targets one test file. AQG uses the test list from Fallow's static plan, the Git diff for `--base`, or the explicit targets for `--test`. It sorts and deduplicates targets before numbering batches from 1. Keep the same selection and batch size when continuing. Check the plan again after adding or removing files. AQG recomputes the list on each invocation.

Fallow checks mutations covered by the selected targets. It can run other tests to confirm overlap. Test files can share mutations, so running every batch can cost more than one full run. Review each batch independently. Two tests in different batches can each provide the reason to remove the other.

For a single large file, pass an exact test ID or narrow the source paths. To review all tests at once, supply only the source paths.

```sh
aqg test-quality mutations src --test tests/orders.test.ts
aqg test-quality mutations src/orders.ts --test 'tests/orders.test.ts::rejects a negative amount'
aqg test-quality mutations src --base origin/main --budget 90s --json
aqg test-quality mutations src/orders.ts
```

Fallow selects Bun or Vitest. The default time budget is 60 seconds with two workers. Use `--test` for one or more test files. Use `--base` for changed and untracked test and spec files in the current package. Without source paths these targeted modes consider all eligible sources. Supply source paths alone for a full matrix in that scope. Fallow normally requires a clean Git checkout. Use `--allow-dirty` only if you intend to run on local changes.

AQG rejects incomplete matrices. It reports review candidates and other tests that detected their mutations. It keeps at least one observed detector per mutation. A missing unique detection does not prove that a test is redundant. Check integration contracts and side effects before removing a case. Repeat the analysis after each change. The command never deletes tests.
