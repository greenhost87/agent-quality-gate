import {
  itReports,
  itReplays,
  itRegistersTypedVisitors,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-replay.ts';
import { describe } from 'bun:test';

import { HOT } from 'agent-quality-gate/testing/oxlint';

import { noClassBench } from './bench.ts';
describe('no-class visitors', () => {
  itRegistersTypedVisitors(
    noClassBench,
    ['ClassDeclaration', 'ClassExpression'],
    [{ suffixes: ['Error', 'Element'] }],
  );
});

describe('no-class reports', () => {
  itReports('reports once per banned class on hot-classes', noClassBench, 'forbidden', HOT);

  itReplays('does not report when options are omitted', noClassBench, [
    {
      name: 'disabled',
      filename: '/bench/disabled.ts',
      code: 'export class HashCache {}\n',
    },
  ]);
});
