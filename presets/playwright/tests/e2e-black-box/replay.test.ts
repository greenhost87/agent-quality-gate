import {
  itRegistersTypedVisitors,
  itSkipsFile,
  itReports,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-replay.ts';
import { describe } from 'bun:test';

import { HOT } from 'agent-quality-gate/testing/oxlint';

import { e2eBlackBoxBench } from './bench.ts';

describe('e2e-black-box visitors', () => {
  itRegistersTypedVisitors(e2eBlackBoxBench, ['ImportDeclaration']);

  itSkipsFile('skips non-e2e files without scanning', e2eBlackBoxBench, '/bench/src/app.ts');
});

describe('e2e-black-box reports', () => {
  itReports(
    'reports dao and database imports on hot-dao-and-database',
    e2eBlackBoxBench,
    ['dao', 'database'],
    HOT,
  );
});
