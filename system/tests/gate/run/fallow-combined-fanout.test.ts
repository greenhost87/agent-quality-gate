import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';

import {
  checkResultFromFallowBoundariesToolRun,
  checkResultFromFallowCombinedBoundariesToolRun,
  checkResultFromFallowCombinedComplexityToolRun,
  checkResultFromFallowCombinedCyclesToolRun,
  checkResultFromFallowCombinedHygieneToolRun,
  checkResultFromFallowComplexityToolRun,
  checkResultFromFallowCyclesToolRun,
  checkResultFromFallowHygieneToolRun,
} from '#system/gate/run/fallow/json-diagnostics.ts';
import { structuralCheckResultFromCombinedToolRun } from '#system/gate/run/fallow/structural-findings.ts';
import type { CheckResult } from '#system/gate/run/check-result.ts';
const fixtures = join(import.meta.dir, 'fixtures');

async function golden(name: string): Promise<string> {
  return readFile(join(fixtures, name), 'utf8');
}

function raw(stdout: string, exitCode: number) {
  return { exitCode, stdout, stderr: '' };
}

function bitwiseEqual(left: CheckResult, right: CheckResult): void {
  expect(JSON.stringify(left)).toBe(JSON.stringify(right));
}

const structuralRules = {
  'prop-drilling': 'error',
  'thin-wrapper': 'error',
  'duplicate-prop-shape': 'error',
} as const;

const parityCases: Array<{
  title: string;
  dedicated: string;
  fromCombined: (run: { exitCode: number; stdout: string; stderr: string }) => CheckResult;
  fromDedicated: (run: { exitCode: number; stdout: string; stderr: string }) => CheckResult;
}> = [
  {
    title: 'boundaries fan-out matches the dedicated dead-code run',
    dedicated: 'fallow-boundaries-fanout.json',
    fromCombined: checkResultFromFallowCombinedBoundariesToolRun,
    fromDedicated: checkResultFromFallowBoundariesToolRun,
  },
  {
    title: 'hygiene fan-out matches the dedicated combined run',
    dedicated: 'fallow-hygiene-fanout.json',
    fromCombined: checkResultFromFallowCombinedHygieneToolRun,
    fromDedicated: checkResultFromFallowHygieneToolRun,
  },
  {
    title: 'complexity fan-out matches the dedicated health run',
    dedicated: 'fallow-complexity-fanout.json',
    fromCombined: checkResultFromFallowCombinedComplexityToolRun,
    fromDedicated: checkResultFromFallowComplexityToolRun,
  },
  {
    title: 'cycles fan-out matches the dedicated dead-code run',
    dedicated: 'fallow-cycles-fanout.json',
    fromCombined: checkResultFromFallowCombinedCyclesToolRun,
    fromDedicated: checkResultFromFallowCyclesToolRun,
  },
];

describe('fallow combined fan-out parity (Stage A / V3b)', () => {
  for (const { title, dedicated, fromCombined, fromDedicated } of parityCases) {
    test(title, async () => {
      const combined = await golden('fallow-combined-fanout.json');
      const dedicatedJson = await golden(dedicated);
      bitwiseEqual(fromCombined(raw(combined, 1)), fromDedicated(raw(dedicatedJson, 1)));
    });
  }

  test('structural fan-out matches the dedicated dead-code run', async () => {
    const combined = await golden('fallow-combined-fanout.json');
    const dedicated = await golden('fallow-structural-fanout.json');
    bitwiseEqual(
      structuralCheckResultFromCombinedToolRun(raw(combined, 1), structuralRules),
      structuralCheckResultFromCombinedToolRun(raw(dedicated, 0), structuralRules),
    );
  });
});
