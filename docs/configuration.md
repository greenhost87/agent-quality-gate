# Configuration

`system/configs/global-config.yaml` in a source checkout, or `dist/configs/global-config.yaml` in an extracted release, is the template for `~/.agent-quality-gate/config.yaml` (or `$AGENT_QUALITY_GATE_HOME/config.yaml`). Supported project fields:

```yaml
projectDefaults:
  ignorePatterns:
    - generated/**
  presets:
    baseline:
      maxInlineParameterObjectMembers: 3

projects:
  - root: /absolute/path/to/app
    entries:
      - src/index.ts
      - bin/*.ts
    ignorePatterns:
      - migrations/**
    includePaths: [src/catalog, web]
    lintOverrides:
      - files: ['web/**']
        rules:
          'aqg/no-dynamic-import': 'off'
    autoFix:
      oxlint: true
      fallow: false
    presets:
      bun-parse: {}
      config: {}
      database: { engine: postgres, driver: bun-sql }
      playwright: {}
      baseline:
        literalDynamicImportFiles: [instrumentation.ts, src/instrumentation.ts]
        maxInlineParameterObjectMembers: 3
        noClassSuffixes: [Error, Element]
      layout:
        placement:
          directories:
            - system/agents
          rootExceptions:
            system/agents:
              - agents.types.ts
        testColocation:
          policy: aqg-repository

  - root: /absolute/path/to/node-bot
    entries: [src/index.js]
    baselinePreset: false
    testRunner: jest
```

- `projectDefaults` is an optional shared project configuration. Nested objects are merged recursively, while project-level scalars and lists replace defaults. A `root` in this section is ignored; each `projects` item must declare its own root.
- `projects` is the allowlist. Each item receives `projectDefaults` before validation and normalization.
- AQG verifies TypeScript and JavaScript projects.
- `root` is an absolute filesystem path. Nested roots win over shallower ancestors for the same `cwd`. A git worktree of a configured root uses that project's presets and other fields; verify runs against the worktree.
- `entries` are project-relative globs. Exports from these Fallow entries are treated as used.
- `ignorePatterns` is an optional list of project-relative globs merged into the packaged Fallow/Oxlint ignore list.
- `includePaths` is a nonempty allowlist of existing project-relative files or directories (not globs). Oxlint checks and fixes only these targets, subject to the existing ignores. Fallow keeps the full project graph and reports source findings that touch an included path; findings owned by manifests, findings without a source location, and tool failures still count. Preset preflights, managed files, and separate preset checks remain project-wide. Omitting `includePaths` checks the whole project. Do not combine `includePaths` with `autoFix.fallow`, which can edit files and manifests outside the selection.
- `lintOverrides` is an ordered list of `{ files, rules }` entries for Oxlint. `files` are project-root-relative globs, and `rules` maps rule IDs to `"error"`, `"warn"`, `"off"`, or `[severity, options]`. The last matching override wins for each specified rule; unspecified rules keep their policy. Warnings are still blocking in verify. Overrides cannot widen `includePaths` or change Fallow rules.
- `autoFix.oxlint` and `autoFix.fallow` independently opt into source edits during verification (both default to `false`). Oxlint uses `--fix`, not dangerous fixes or suggestions; Fallow uses `fix --yes --no-create-config` with a disposable AQG config. Fixes run sequentially before read-only analysis; Fallow may remove unused exports, dependencies, or enum members. Enabling either option allows verify and stop hooks to edit project files. Set these boolean values per project or under `projectDefaults`; invalid `autoFix` settings skip that project.
- `presets` is an optional map of shipped names from `presets/*/manifest.json` and home-installed names from `$AGENT_QUALITY_GATE_HOME/presets/<name>/` (install with `bun ./system/install/cli.ts preset <absolute-source-root>` or `aqg-presets` `bun run install`). Each key activates the preset; its object contains that preset's options. Use `{}` when no options are needed. Resolution order: shipped, then home install. Required presets are activated transitively. Automatic integrations ignore unknown optional names. Explicit CLI checks reject them. Details live in each shipped preset's README under `presets/<name>/`.
- AQG 3 requires inline options under `presets.<name>`. Use `presets.layout.placement` and `presets.layout.packages` for layout settings. AQG does not translate old preset names. Remove the obsolete project fields `intrinsicInteractions`, `lifecycleCallbacks` and `actionCompatibility` from projects and `projectDefaults`.
- `baselinePreset` defaults to `baseline`. Set `false` to omit the shipped house-style preset, or name a shipped or home-installed preset to load in its place. Install replacements under their own names and configure their options under `presets.<name>`. An explicit unknown replacement fails verification. This field takes precedence over an explicit or inherited `presets.baseline` entry. If an active preset requires the shipped baseline by name, verify fails rather than reactivating it silently. Packaged Oxlint and Fallow checks still run with any selection.
- `uiInventory: true` enables [static interaction requirements](cli.md#ui-inventory) for Playwright. The default is off. The `playwright-scenarios` preset also activates this check. Both use the `agent-ui-inventory` binary installed by `aqg install`.
- `testRunner` selects static test policy, not a command to execute. The default `bun` retains baseline's Bun mock rule when baseline is active. Set `jest` to activate the separate shipped Jest preset (including Jest globals in conventional test files) and turn off the Bun mock rule from the shipped baseline. This also works with `baselinePreset: false`. Listing the `jest` preset under `presets` also selects its policy unless another runner is set explicitly. Use the project's own `npm test`, `bun test`, or equivalent to execute tests.
- A list such as `presets: [config]` selects presets without options. A separate `presetConfig` field is invalid in AQG 3. Use a map to configure the baseline rules.
  - `presets.baseline.literalDynamicImportFiles` lists exact project-relative runtime-boundary files where `aqg/no-dynamic-import` permits relative string-literal imports such as `import('./node-runtime')`. Dynamic imports remain forbidden elsewhere; computed and package-specifier imports remain forbidden in listed files.
  - `presets.baseline.maxInlineParameterObjectMembers` caps members on inline object types in parameters (`aqg/max-inline-parameter-object-members`). Omit or use `-1` to leave the rule inactive; a non-negative integer enables the cap.
  - `presets.baseline.noClassSuffixes` enables `aqg/no-class`. Omit to leave it inactive; `[]` bans every runtime class, `["Error", "Element"]` allows those suffixes.
  - `presets.baseline.noNullishExceptUndefined: true` enables `aqg/no-nullish-except-undefined`; only `T | undefined` is allowed as absence (standalone `void` function returns remain allowed).
  - `presets.baseline.noMixedNullishTypes` controls `aqg/no-mixed-nullish-types`, which is enabled by default; set `false` to disable it.
  - `presets.bun-parse.scriptDirectories` lists CLI-only directories that production modules cannot import from. It defaults to `[]`; set `[scripts]` to check the root `scripts/` directory.
  - `presets.bun-parse.typeofObjectMode` tunes `bun-parse/no-typeof-object`: `strict` (default; ban typeof-object and `Array.isArray`), `typeof-only` (typeof-object only), or `off`.
  - `presets.config.environmentPath` relocates the managed environment helper and the matching `process.env` boundary exemption from `system/config/environment.ts` to another project-relative `.ts` path.
  - `presets.database.engine` selects `postgres` (default) or `sqlite`. The driver defaults to `bun-sql` for PostgreSQL and `bun-sqlite` for SQLite. See [Database drivers](#database-drivers).
  - `presets.database.infrastructureImports` lists exact module specifiers rejected in test/E2E files outside managed database setup. It defaults to `[]`; the former `pg`, `@testcontainers/postgresql`, `testcontainers`, and `node-pg-migrate` list must be configured explicitly when those boundaries are required. Migration imports and database lifecycle restrictions remain checked independently.
  - `presets.database.databaseDirectory` relocates the managed SQLite database directory from `system/database`.
  - `presets.database.testDatabasePath` relocates the managed SQLite test helper from `tests/setup/testDatabase.ts`. Use a project-relative path ending in `testDatabase.ts`.
  - `presets.playwright.e2eDirectory` sets the directory scoped by E2E rules (empty by default, so E2E-directory checks are inactive until configured); `externalMockOrigins` allows specific external interception origins (default `[]`), and `processRunnerImports` lists additional process-runner imports disallowed in E2E tests.
  - `presets.layout.testColocation` with `policy: application` accepts a project-relative `directory` (defaults to `tests`) and `allowedTestFiles` for exact out-of-directory test paths. See the layout preset README.
  - `presets.layout.packages` configures `allowedRootModules`, `alwaysAllowedDependencies`, `compositionDirectories`, `declaredDependencies`, `nonProductionDirectories`, `privatePackages`, `testDirectories`, and `testImportablePrivatePackages`. Lists default to `[]` and declared dependencies to `{}`; directory classifications and test exceptions must be supplied explicitly. See the layout preset README for examples.

The CLI rejects invalid or duplicate projects, unknown preset names and the obsolete fields listed above. Automatic integrations ignore unknown project keys. They skip projects that have invalid options, such as a separate `presetConfig` or invalid `autoFix` booleans. Malformed YAML yields an empty allowlist. Each preset validates its own options.

Managed-path relocation changes destinations and rule options without rewriting payload imports. If other managed files still import canonical `@/system/config/environment` or `@/system/database/*` specifiers, configure those aliases to resolve to the relocated files.

## Node package in a monorepo

Register the repository once for each package that needs a separate policy. For example, a backend and its nested frontend can share a policy.

```yaml
projects:
  - root: /work/monorepo
    scope: services/store
    entries: [src/main.ts, web/src/main.tsx]
    testRunner: vitest
    testDirectories: [testkit]
    presets:
      baseline:
        unknownParameters: boundary-parse
        allowedAbsence: 'null'
    fallow:
      workspaces:
        patterns: [web]
      duplicates:
        mode: semantic
        near: true
        ignore: ['web/**', '**/*.generated.ts']
        ignoreDefaults: false
        ignoreSymlinks: true
      ignoreDependencies: [example-peer]
      ignoreExports:
        - file: src/main.ts
          exports: [bootstrap]
      overrides:
        - files: ['src/**/*.ts']
          rules: { unused-exports: error }
    boundaryFiles:
      aqg/no-nullish-except-undefined: [src/http/external.ts]
```

`root` selects the checkout. AQG maps it to the active linked worktree before resolving `scope`. Use an existing relative directory without globs, symlinks or parent segments. Without `scope`, the project starts at `root`. Entries, dependencies, preset files, test directories, source selection, diagnostic paths and `.aqg/` are relative to the selected package. Add `.aqg/` to Git exclusions in the repository. AQG warns when Git can track it.

Use distinct scopes for sibling packages. With multiple scopes, diagnostic paths from the repository root include the scope. JSON output includes `projectRoot`. From the repository root, `verify` visits scopes in configuration order until a check fails. `audit` collects all results. Inside a scope, AQG selects the deepest matching scope. Run `doctor` and `report` inside one scope. Avoid overlapping package policies. A parent scope still includes nested directories unless explicitly excluded. A nested frontend with its own dependencies can use `fallow.workspaces.patterns` as shown above. Declare dependencies in the package that imports them.

- `testDirectories` adds exact package-relative directory prefixes to the baseline test rules, the Jest mock rule, test-quality and clone checks. It does not activate a test runner. Use `testRunner: vitest` with baseline to recognize global `vi`. Baseline also recognizes imported Vitest APIs and aliases. The mock rule checks `vi.mock`, `vi.doMock` and `vi.spyOn` against project implementations.
- `unknownParameters` defaults to `type-guard-only`. In `boundary-parse` mode, pass a directly annotated `unknown` parameter to Valibot as the second argument of `parse`, `safeParse`, `parseAsync` or `safeParseAsync`. Use an import or a constant alias. Each use must meet this condition. Type predicates on these parameters fail. This static check cannot establish what the schema accepts.
- `allowedAbsence` selects the permitted type annotation. Quote `'null'` in YAML. The other choice is `'undefined'`. Both reject optional annotations and permit standalone `void` returns. The existing `noNullishExceptUndefined: true` option still works. The rule checks types only.
- `boundaryFiles` applies after `lintOverrides`. Each key disables one rule in the listed files. Use existing exact paths without globs or symlinks. An active preset must list the rule in its `boundaryRules` export. Baseline permits `aqg/no-unknown-parameters`, `aqg/no-nullish-except-undefined` and `aqg/no-mixed-nullish-types`.
- Fallow adds `testDirectories` to `fallow.production.ignore` for production dead-code and health checks. Use `production.ignore` for additional package-relative globs. Clone detection keeps these files unless its own ignore patterns match them.
- `fallow.duplicates.ignore` adds package-relative globs to the packaged clone exclusions. `ignoreDefaults` defaults to `false` so clone detection can include tests. Set it to `true` to apply the Fallow defaults for generated files, tests and mocks. Set `ignoreSymlinks` to `true` to exclude symlinked instances.
- `fallow.duplicates.mode` accepts `strict`, `mild`, `weak` and `semantic`. `near` enables detection of similar function bodies. `minTokens`, `minLines` and `minOccurrences` control the minimum clone size and count. AQG uses `mild`, `near: true`, 30 tokens, 3 lines and 2 occurrences for the main clone check by default. AQG reports clone groups individually.
- `fallow.ignoreDependencies` accepts exact package names for unused and unlisted dependency findings. `fallow.ignoreExports` exempts specific export names in files that match each `file` glob. It applies to unused and duplicate export findings. List enough locations to leave at most one matching export in a duplicate group.
- `fallow.rules` accepts `error` or `off` for `duplicate-exports`, `unused-dependencies`, `unused-dev-dependencies`, `unused-optional-dependencies`, `unlisted-dependencies`, `type-only-dependencies` and `test-only-dependencies`. A package with separate dependency checks and intentional duplicate exports can use `rules: { duplicate-exports: 'off', unused-dependencies: 'off', unlisted-dependencies: 'off' }` under `fallow`. Quote `'off'` in YAML. These settings apply to the entire package. Directory overrides apply only to file-level rules and accept only `error` severity.
- Oxlint accepts empty decorated classes. AQG skips the `typescript/consistent-type-imports` fix to preserve runtime imports for decorator metadata. The read-only pass still checks imports. If a file is outside the TypeScript project, review the tsconfig includes before excluding the file with `ignorePatterns`.
- Preset dependency ranges must have a minimum version at or above the required minimum. For example, `^1.6.0` satisfies a minimum of `1.4.2`. The range `^1.3.0` fails.

## Database drivers

Choose one engine and driver per project. AQG checks the combination before it writes managed files.

| Configuration under `presets`                                       | Required driver packages                     | DAO API                                    |
| ------------------------------------------------------------------- | -------------------------------------------- | ------------------------------------------ |
| `database: {}` or `database: { engine: postgres, driver: bun-sql }` | Built into Bun                               | Bun SQL tagged templates                   |
| `database: { engine: postgres, driver: pg }`                        | `pg` ≥ 8.16.0 and `@types/pg` ≥ 8.15.0 (dev) | `sql.query(text, values)`, `sql.connect()` |
| `database: { engine: postgres, driver: postgres.js }`               | `postgres` ≥ 3.4.7                           | postgres.js tagged templates               |
| `database: { engine: sqlite }`                                      | Built into Bun                               | `bun:sqlite` via `getDatabase()`           |

All PostgreSQL drivers use the same [migration and Testcontainers setup](../presets/database/README.md). The managed CLI and test runner still require Bun. After upgrading or changing the driver, run verification to refresh `.aqg/database/`. Run `bun .aqg/database/scripts/sync-database-managed.ts` to update the managed files, including `system/database/driver.ts`. Check the generated DAO examples and adapt existing queries to the selected API. Verify again.

For [SQLite](../presets/database-sqlite/README.md), replace the deprecated `database-sqlite` key with `database` and add `engine: sqlite`. Keep any `databaseDirectory` and `testDatabasePath` options under that key. The old key still works with a warning. Use only one key. The SQLite files, rule IDs and sync helper retain the `database-sqlite` name.

## Shipped presets

| Preset                 | `presets.<name>` options                                                                                                                                                    | Core contract                                                                               |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `baseline` (default)   | `literalDynamicImportFiles`, `maxInlineParameterObjectMembers`, `noClassSuffixes`, `noNullishExceptUndefined`, `noMixedNullishTypes`, `unknownParameters`, `allowedAbsence` | TypeScript house rules (type-only files, aliases, unions, …)                                |
| `bun-parse`            | `scriptDirectories`, `typeofObjectMode`                                                                                                                                     | Ban recursive handmade JSON ADTs / plain-object typeof guards; prefer Bun + valibot         |
| `config`               | `environmentPath`                                                                                                                                                           | Env access only via the managed environment helper (default `system/config/environment.ts`) |
| `database`             | `engine`, `driver`, `infrastructureImports`, `databaseDirectory`, `testDatabasePath`                                                                                        | PostgreSQL or SQLite connection, migrations, isolated tests and DAO boundaries              |
| `database-sqlite`      | `databaseDirectory`, `testDatabasePath`                                                                                                                                     | Deprecated alias for `database: { engine: sqlite }`                                         |
| `playwright`           | `e2eDirectory`, `externalMockOrigins`, `processRunnerImports`                                                                                                               | Configured E2E directory and DAO / `system/database` import boundaries                      |
| `nextjs`               | none                                                                                                                                                                        | Native Next.js rules in the UI group                                                        |
| `playwright-scenarios` | `enabled: false` disables the preset. See [optional analyzer](installation.md#native-analyzer).                                                                             | Static UI interaction and scenario coverage                                                 |
| `test-quality`         | Optional for Bun and Vitest. Include test paths in the verification scope.                                                                                                  | [Unit test operations, duplicate bodies and assertions](cli.md#test-quality)                |
| `jest`                 | none                                                                                                                                                                        | Jest globals and protection against mocking project implementations                         |
| `layout`               | `placement`, `testColocation`, `packages`                                                                                                                                   | Repository layout, test colocation, package graph                                           |
| `n8n-lints`            | none                                                                                                                                                                        | Portable n8n-style lints (skipped tests, catch hygiene, string discipline)                  |

Other presets can be installed from an optional preset repository under `$AGENT_QUALITY_GATE_HOME/presets/<name>/`. Only the names in the shipped catalog above are bundled with AQG; a directory under `presets/` alone does not make a preset shipped. Managed destinations are fixed by their manifests except for the documented `config.environmentPath` and SQLite path options.
