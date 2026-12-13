import {
  itRegistersTypedVisitors,
  itReports,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-replay.ts';
import { describe } from 'bun:test';

import { HOT } from 'agent-quality-gate/testing/oxlint';

import { noTrivialConstWrappersBench } from './bench.ts';
describe('no-trivial-const-wrappers visitors', () => {
  itRegistersTypedVisitors(noTrivialConstWrappersBench, ['Program', 'CallExpression']);
});

describe('no-trivial-const-wrappers reports', () => {
  itReports(
    'reports once per trivial const wrapper on hot-functions',
    noTrivialConstWrappersBench,
    'trivialConstWrapper',
    HOT,
  );
});
