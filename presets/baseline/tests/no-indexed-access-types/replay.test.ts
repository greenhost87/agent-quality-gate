import {
  itReports,
  itReplays,
  itRegistersTypedVisitors,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-replay.ts';
import { describe } from 'bun:test';

import { HOT } from 'agent-quality-gate/testing/oxlint';
import { readRuleFixture } from 'agent-quality-gate/internal/presets/baseline/tests/support/read-rule-fixture.ts';

import { noIndexedAccessTypesBench } from './bench.ts';
describe('no-indexed-access-types visitors', () => {
  itRegistersTypedVisitors(noIndexedAccessTypesBench, ['TSIndexedAccessType']);
});

describe('no-indexed-access-types reports', () => {
  itReports(
    'reports once per indexed access on hot-indexed',
    noIndexedAccessTypesBench,
    'forbidden',
    HOT * 2,
  );

  itReplays('allows (typeof identifier)[number]', noIndexedAccessTypesBench, [
    {
      name: 'runtime-element',
      filename: '/bench/runtime-element.types.ts',
      code: readRuleFixture(import.meta.dir, 'runtime-element.txt'),
    },
  ]);

  itReplays(
    'still reports other indexed access shapes',
    noIndexedAccessTypesBench,
    [
      {
        name: 'other-shapes',
        filename: '/bench/other-shapes.types.ts',
        code: readRuleFixture(import.meta.dir, 'other-shapes.txt'),
      },
    ],
    [['forbidden', 'forbidden', 'forbidden']],
  );
});
