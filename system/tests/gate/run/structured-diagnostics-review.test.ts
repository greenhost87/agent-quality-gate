import { expect, test } from 'bun:test';
import { checkResultFromFallowHygieneToolRun } from '#system/gate/run/fallow/json-diagnostics.ts';

test('maps dependency and duplicate export findings with their source locations', () => {
  const result = checkResultFromFallowHygieneToolRun({
    exitCode: 1,
    stdout: JSON.stringify({
      kind: 'combined',
      check: {
        total_issues: 6,
        duplicate_exports: [
          {
            export_name: 'Button',
            locations: [
              { path: 'src/ui/button.ts', line: 3, col: 1 },
              { path: 'src/forms/button.ts', line: 7, col: 4 },
            ],
          },
        ],
        unused_dev_dependencies: [{ package_name: 'vitest', path: 'package.json', line: 1 }],
        unused_optional_dependencies: [{ package_name: 'fsevents', path: 'package.json', line: 1 }],
        type_only_dependencies: [{ package_name: 'types-only', path: 'package.json', line: 2 }],
        test_only_dependencies: [{ package_name: 'test-lib', path: 'package.json', line: 3 }],
        unlisted_dependencies: [
          {
            package_name: 'missing-pkg',
            imported_from: [{ path: 'src/a.ts', line: 1, col: 0 }],
          },
        ],
      },
      dupes: { clone_groups: [] },
    }),
    stderr: '',
  });
  expect(result.exitCode).toBe(1);
  const rules = new Set(result.diagnostics.map((diagnostic) => diagnostic.ruleId));
  expect(rules.has('unused-dev-dependency')).toBe(true);
  expect(rules.has('unused-optional-dependency')).toBe(true);
  expect(rules.has('type-only-dependency')).toBe(true);
  expect(rules.has('test-only-dependency')).toBe(true);
  expect(result.diagnostics.find((d) => d.ruleId === 'unlisted-dependency')).toMatchObject({
    message: 'missing-pkg',
    location: { path: 'src/a.ts', line: 1, column: 0 },
  });
  expect(result.diagnostics.find((d) => d.ruleId === 'duplicate-export')).toMatchObject({
    message: 'Button',
    location: { path: 'src/ui/button.ts', line: 3, column: 1 },
    related: [{ path: 'src/forms/button.ts', line: 7, column: 4, role: 'duplicate-export' }],
  });
});
