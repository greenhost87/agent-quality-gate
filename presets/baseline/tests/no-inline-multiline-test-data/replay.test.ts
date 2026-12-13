import {
  itReports,
  itReplays,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-replay.ts';
import { describe, expect, it } from 'bun:test';

import { replayCreateOnceRule } from 'agent-quality-gate/testing/oxlint';
import { readRuleFixture } from 'agent-quality-gate/internal/presets/baseline/tests/support/read-rule-fixture.ts';

import { noInlineMultilineTestDataBench } from './bench.ts';
describe('no-inline-multiline-test-data reports', () => {
  itReports(
    'reports once per newline join on hot-test-data',
    noInlineMultilineTestDataBench,
    'inlineData',
    120,
  );

  it('applies test directory overrides when the options change', () => {
    const file = {
      cwd: '/bench',
      filename: '/bench/checks/sample.ts',
      code: readRuleFixture(import.meta.dir, 'static-concat.txt'),
    };
    const result = replayCreateOnceRule({
      ...noInlineMultilineTestDataBench,
      cases: [
        { ...file, name: 'configured', options: [{ testDirectories: ['checks'] }] },
        { ...file, name: 'other', options: [{ testDirectories: ['specs'] }] },
      ],
    });
    expect(result.cases[0]?.reports.map((report) => report.messageId)).toEqual(['inlineData']);
    expect(result.cases[1]?.reports).toEqual([]);
  });

  itReplays(
    'reports the outer static concatenation once',
    noInlineMultilineTestDataBench,
    [
      {
        name: 'static-concat',
        filename: '/bench/tests/static-concat.test.ts',
        code: readRuleFixture(import.meta.dir, 'static-concat.txt'),
      },
    ],
    [['inlineData']],
  );

  itReplays(
    'still reports a multiline literal inside a non-static join',
    noInlineMultilineTestDataBench,
    [
      {
        name: 'dynamic-join',
        filename: '/bench/tests/dynamic-join.test.ts',
        code: readRuleFixture(import.meta.dir, 'dynamic-join.txt'),
      },
    ],
    [['inlineData']],
  );

  itReplays('ignores single-line string data', noInlineMultilineTestDataBench, [
    {
      name: 'one-line',
      filename: '/bench/tests/one-line.test.ts',
      code: readRuleFixture(import.meta.dir, 'one-line.txt'),
    },
  ]);
});
