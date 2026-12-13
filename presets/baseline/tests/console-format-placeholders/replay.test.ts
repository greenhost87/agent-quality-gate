import {
  itRegistersTypedVisitors,
  itReports,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-replay.ts';
import { describe } from 'bun:test';

import { HOT } from 'agent-quality-gate/testing/oxlint';

import { consoleFormatPlaceholdersBench } from './bench.ts';
describe('console-format-placeholders visitors', () => {
  itRegistersTypedVisitors(consoleFormatPlaceholdersBench, ['CallExpression']);
});

describe('console-format-placeholders reports', () => {
  itReports(
    'reports once per dynamic console.debug call on hot-mixed',
    consoleFormatPlaceholdersBench,
    'dynamic',
    HOT,
  );
});
