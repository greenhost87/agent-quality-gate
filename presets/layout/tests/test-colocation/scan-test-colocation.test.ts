import { join, resolve } from 'node:path';
import { describe, expect, it } from 'bun:test';

import { listFallowDiscoveredFiles } from 'agent-quality-gate/shared/verify';
import {
  findTestColocationViolationsFromRelativePaths,
  rejectMisplacedTestsFromRelativePaths,
  type TestColocationPolicy,
} from 'agent-quality-gate/internal/presets/layout/scan-test-colocation.ts';

function expectRejectedPaths(
  paths: readonly string[],
  expected: readonly string[],
  policy: TestColocationPolicy = 'aqg-repository',
): void {
  const result = rejectMisplacedTestsFromRelativePaths(paths, { policy });
  expect(result.exitCode).toBe(1);
  const text = result.diagnostics
    .map((diagnostic) =>
      [diagnostic.ruleId, diagnostic.location?.path, diagnostic.message].join(' '),
    )
    .join('\n');
  for (const message of expected) {
    expect(text).toContain(message);
  }
}

describe('local test colocation', () => {
  it('rejects test files dumped in top-level tests/', () => {
    expectRejectedPaths(
      ['tests/example.test.ts'],
      ['layout/test-colocation', 'tests/example.test.ts'],
    );
  });

  it('rejects test files outside owner tests directories', () => {
    expectRejectedPaths(['gate/example.test.ts'], ['gate/example.test.ts']);
  });

  it('rejects bench files outside owner tests directories', () => {
    expectRejectedPaths(['gate/example.bench.ts'], ['gate/example.bench.ts']);
  });

  it('allows colocated owner tests and preset example tests', () => {
    expect(
      rejectMisplacedTestsFromRelativePaths([
        'adapters/cursor/tests/cursor.test.ts',
        'presets/demo/tests/demo.test.ts',
        'presets/demo/tests/demo.bench.ts',
        'presets/demo/examples/tests/orders.database.integration.test.ts',
      ]),
    ).toEqual({ exitCode: 0, diagnostics: [] });
  });

  it('rejects application test files outside tests/', () => {
    expectRejectedPaths(
      ['system/workflows/draft/example.test.ts'],
      ['system/workflows/draft/example.test.ts', 'test and bench files must live under tests/'],
      'application',
    );
  });

  it('allows application tests and setup helpers under tests/', () => {
    expect(
      rejectMisplacedTestsFromRelativePaths(
        [
          'tests/setup/helper.ts',
          'tests/support/helper.ts',
          'tests/workflows/draft/example.test.ts',
        ],
        { policy: 'application' },
      ),
    ).toEqual({ exitCode: 0, diagnostics: [] });
  });

  it('rejects database setup files under tests/setup/', () => {
    expectRejectedPaths(
      ['tests/setup/helper.ts'],
      ['tests/setup/helper.ts', 'AQG shared test helpers belong under system/tests/support/'],
    );
  });

  it('rejects non-support helpers directly under tests/', () => {
    expectRejectedPaths(
      ['tests/database.integration.ts'],
      [
        'tests/database.integration.ts',
        'AQG shared test helpers belong under system/tests/support/',
      ],
    );
  });
});

describe('test-colocation scan', () => {
  it('accepts centralized system tests and rejects their former locations', () => {
    expect(
      findTestColocationViolationsFromRelativePaths(
        ['system/tests/gate/verify.test.ts', 'system/tests/oxlint/rule-bench/bench.test.ts'],
        { policy: 'aqg-repository' },
      ),
    ).toEqual([]);
    expect(
      findTestColocationViolationsFromRelativePaths(
        [
          'system/gate/tests/verify.test.ts',
          'system/scripts/oxlint-ast-bench/tests/bench.test.ts',
          'tests/system/gate/verify.test.ts',
          'tests/system/scripts/oxlint-ast-bench/bench.test.ts',
        ],
        { policy: 'aqg-repository' },
      ),
    ).toHaveLength(4);
  });

  it('discovers misplaced tests when the gate enables Fallow production mode', async () => {
    const root = resolve(
      import.meta.dir,
      '../../.quality-fixtures/local-test-colocation/invalid-application-colocated',
    );
    const list = await listFallowDiscoveredFiles({
      projectRoot: root,
      fallowConfigPath: join(root, 'fallow.json'),
    });
    expect(list.ok).toBe(true);
    if (!list.ok) {
      return;
    }
    expect(list.files).toContain('system/workflows/draft/example.test.ts');
  });

  it('allows Playwright tests under tests/ without relaxing helper placement', () => {
    const violations = findTestColocationViolationsFromRelativePaths(
      [
        'tests/e2e/login.pw.ts',
        'tests/e2e/login.helpers.ts',
        'tests/e2e/login.pw.helpers.ts',
        'tests/support/login.helpers.ts',
        'tests/setup/login-seed.ts',
      ],
      { policy: 'application' },
    );
    expect(violations).toEqual([
      {
        path: 'tests/e2e/login.helpers.ts',
        reason: 'top-level tests/ may only hold helpers under tests/support/ or tests/setup/',
      },
      {
        path: 'tests/e2e/login.pw.helpers.ts',
        reason: 'top-level tests/ may only hold helpers under tests/support/ or tests/setup/',
      },
    ]);
  });

  it('rejects Playwright tests outside application tests/ including support-like paths', () => {
    const violations = findTestColocationViolationsFromRelativePaths(
      ['app/login.pw.ts', 'system/tests/login.pw.ts'],
      { policy: 'application' },
    );
    expect(violations).toEqual([
      { path: 'app/login.pw.ts', reason: 'test and bench files must live under tests/' },
      { path: 'system/tests/login.pw.ts', reason: 'test and bench files must live under tests/' },
    ]);
  });

  it('requires tests under the configured package directory except explicitly allowed files', () => {
    const config = {
      policy: 'application',
      directory: 'cli/tests',
      allowedTestFiles: ['bin/check-refs.test.ts'],
    } as const;
    const files = [
      'bin/check-refs.test.ts',
      'bin/check-refs-extra.test.ts',
      'cli/tests/commands/run.test.ts',
      'cli/tests/setup/config.ts',
      'cli/tests/support/process.ts',
      'cli/tests/commands/helper.ts',
      'cli/tests-other/run.test.ts',
      'cli/src/main.test.ts',
      'tests/legacy.test.ts',
    ];
    expect(findTestColocationViolationsFromRelativePaths(files, config)).toEqual([
      {
        path: 'bin/check-refs-extra.test.ts',
        reason: 'test and bench files must live under cli/tests/',
      },
      { path: 'cli/src/main.test.ts', reason: 'test and bench files must live under cli/tests/' },
      {
        path: 'cli/tests-other/run.test.ts',
        reason: 'test and bench files must live under cli/tests/',
      },
      {
        path: 'cli/tests/commands/helper.ts',
        reason: 'cli/tests/ may only hold helpers under cli/tests/support/ or cli/tests/setup/',
      },
      { path: 'tests/legacy.test.ts', reason: 'test and bench files must live under cli/tests/' },
    ]);
  });

  it('requires repository shared helpers to live under system/', () => {
    const violations = findTestColocationViolationsFromRelativePaths(
      [
        'presets/layout/tests/login.pw.ts',
        'system/tests/support/login.helpers.ts',
        'tests/support/login.helpers.ts',
      ],
      { policy: 'aqg-repository' },
    );
    expect(violations).toEqual([
      {
        path: 'tests/support/login.helpers.ts',
        reason: 'AQG shared test helpers belong under system/tests/support/',
      },
    ]);
  });
});
