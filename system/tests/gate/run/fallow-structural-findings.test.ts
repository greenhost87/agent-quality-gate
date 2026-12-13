import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'bun:test';

import {
  structuralCheckResultFromCombinedToolRun,
  structuralRulesAllOff,
} from '#system/gate/run/fallow/structural-findings.ts';
import { emptyCheckResult, type Diagnostic } from '#system/gate/run/check-result.ts';
import { useExecuteVerifyProjects } from '#system/tests/support/execute-verify-fixture.ts';
import { useIsolatedAgentQualityGateHome } from '#system/tests/support/isolated-home.ts';
import type { ToolRunResult } from '#system/gate/run/execute-verify.ts';
import {
  groupDiagnosticsForPresentation,
  renderDiagnosticBlocks,
} from '#system/gate/quality-gate-run/present-diagnostics.ts';
import { emptyToolResult, fallowPhase, stubVerifyTools } from './verify-phases-helpers.ts';

useIsolatedAgentQualityGateHome();
const { sharedCleanProject, runVerifyWithLauncher } = useExecuteVerifyProjects();

function output(stdout: string): ToolRunResult {
  return { exitCode: 0, stdout, stderr: '' };
}

function emptyCombinedJson(): string {
  return '{"kind":"combined","check":{"total_issues":0},"dupes":{"clone_groups":[]},"health":{"findings":[]}}';
}

function rules(severity: 'off' | 'warn' | 'error' = 'error') {
  return {
    'prop-drilling': severity,
    'thin-wrapper': severity,
    'duplicate-prop-shape': severity,
  } as const;
}

function present(result: { diagnostics: readonly Diagnostic[] }): string {
  return renderDiagnosticBlocks(groupDiagnosticsForPresentation(result.diagnostics));
}

const propDrilling = output(
  JSON.stringify({
    kind: 'combined',
    check: {
      total_issues: 0,
      prop_drilling_chains: [
        {
          prop: 'title',
          hops: [
            { component: 'Source', file: 'src/index.ts', line: 3 },
            { component: 'Middle', file: 'src/middle.ts', line: 5 },
            { component: 'End', file: 'src/end.ts', line: 7 },
          ],
        },
      ],
    },
    dupes: { clone_groups: [] },
    health: { findings: [] },
  }),
);

test('verify blocks structural errors even when the analyzer exits zero', async () => {
  const result = await runVerifyWithLauncher(
    await sharedCleanProject(),
    stubVerifyTools({
      fallow: ({ args }) =>
        fallowPhase(args) === 'combined' ? propDrilling : emptyToolResult(args),
    }),
  );
  expect(result.exitCode).toBe(1);
  expect(present(result)).toContain('fallow/prop-drilling');
  expect(present(result)).toContain('Source -> Middle -> End');
});

test('structural warnings are visible without failing and disabled rules skip analysis', () => {
  const warning = rules('warn');
  expect(structuralRulesAllOff(warning)).toBe(false);
  const result = structuralCheckResultFromCombinedToolRun(propDrilling, warning);
  expect(result.exitCode).toBe(0);
  expect(present(result)).toContain('warning fallow/prop-drilling');
  expect(structuralRulesAllOff(rules('off'))).toBe(true);
});

test('empty structural arrays pass and malformed output fails closed', () => {
  const clean = structuralCheckResultFromCombinedToolRun(output(emptyCombinedJson()), rules());
  expect(clean).toEqual(emptyCheckResult());
  for (const invalid of ['{}', '{"check":{}}']) {
    const result = structuralCheckResultFromCombinedToolRun(output(invalid), rules());
    expect(result.exitCode).toBe(1);
    expect(result.failures?.[0]?.message ?? '').toContain('invalid JSON');
  }
});

test('positive total_issues without findings is a protocol failure', () => {
  const result = structuralCheckResultFromCombinedToolRun(
    output(
      '{"kind":"combined","check":{"total_issues":1},"dupes":{"clone_groups":[]},"health":{"findings":[]}}',
    ),
    rules(),
  );
  expect(result.exitCode).toBe(1);
  expect(result.diagnostics).toEqual([]);
  expect(result.failures?.[0]?.message ?? '').toContain(
    'total_issues without recognizable findings',
  );
});

test('positive total_issues with non-structural findings is ignored by structural check', () => {
  const result = structuralCheckResultFromCombinedToolRun(
    output(
      JSON.stringify({
        kind: 'combined',
        check: {
          total_issues: 1,
          unused_exports: [{ path: 'src/unused.ts', export_name: 'unused' }],
        },
        dupes: { clone_groups: [] },
        health: { findings: [] },
      }),
    ),
    rules(),
  );
  expect(result).toEqual(emptyCheckResult());
});

test('all three structural arrays produce located diagnostics independently of total_issues', async () => {
  const text = await readFile(
    join(import.meta.dir, 'fixtures/fallow-structural-findings.json'),
    'utf8',
  );
  const result = structuralCheckResultFromCombinedToolRun(output(text), rules());
  expect(result.exitCode).toBe(1);
  const presented = present(result);
  for (const expected of [
    'app/title.tsx:3',
    'fallow/prop-drilling',
    'app/wrapper.tsx:7',
    'fallow/thin-wrapper',
    'app/select.tsx:11',
    'fallow/duplicate-prop-shape',
  ]) {
    expect(presented).toContain(expected);
  }
});

test('process failure is retained instead of interpreted as no findings', () => {
  const result = structuralCheckResultFromCombinedToolRun(
    { exitCode: 2, stdout: '', stderr: 'analyzer crashed' },
    rules(),
  );
  expect(result).toMatchObject({
    exitCode: 2,
    diagnostics: [],
    failures: [{ message: 'analyzer crashed' }],
  });
});
