import {
  itReports,
  itReplays,
  itRegistersTypedVisitors,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-replay.ts';
import { describe, expect, it } from 'bun:test';

import { replayCreateOnceRule } from 'agent-quality-gate/testing/oxlint';
import { HOT } from 'agent-quality-gate/testing/oxlint';

import { noJsonParseJsonStringifyBench } from './bench.ts';

describe('no-json-parse-json-stringify visitors', () => {
  itRegistersTypedVisitors(noJsonParseJsonStringifyBench, ['CallExpression']);
});

describe('no-json-parse-json-stringify reports', () => {
  itReports(
    'reports once per deep-copy idiom on hot-copies',
    noJsonParseJsonStringifyBench,
    'noJsonParseJsonStringify',
    HOT,
  );

  it('reports computed-member JSON["parse"](JSON["stringify"](...))', () => {
    const result = replayCreateOnceRule({
      ...noJsonParseJsonStringifyBench,
      cases: [
        {
          name: 'computed',
          filename: '/bench/computed.ts',
          code: 'const copy = JSON["parse"](JSON["stringify"](value));',
        },
        {
          name: 'casted',
          filename: '/bench/casted.ts',
          code: 'const copy = JSON.parse(JSON.stringify(value as object));',
        },
        {
          name: 'escaped',
          filename: '/bench/escaped.test.ts',
          code: String.raw`J\u0053ON.parse(J\u0053ON.stringify(value));`,
        },
      ],
    });
    expect(result.cases.at(-1)?.reports).toHaveLength(1);
    expect(result.cases[0]?.reports.length).toBe(1);
    expect(result.cases[1]?.reports.length).toBe(1);
  });

  itReplays(
    'allows lone parse, lone stringify, structuredClone, and split locals',
    noJsonParseJsonStringifyBench,
    [
      {
        name: 'lone-parse',
        filename: '/bench/lone-parse.ts',
        code: 'const parsed = JSON.parse(text);',
      },
      {
        name: 'lone-stringify',
        filename: '/bench/lone-stringify.ts',
        code: 'const text = JSON.stringify(value);',
      },
      {
        name: 'clone',
        filename: '/bench/clone.ts',
        code: 'const copy = structuredClone(value);',
      },
      {
        name: 'split-locals',
        filename: '/bench/split.ts',
        code: 'const text = JSON.stringify(value); const copy = JSON.parse(text);',
      },
    ],
  );
});
