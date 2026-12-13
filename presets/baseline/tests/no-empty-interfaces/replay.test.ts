import {
  itRegistersTypedVisitors,
  itReports,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-replay.ts';
import { describe } from 'bun:test';

import { HOT } from 'agent-quality-gate/testing/oxlint';

import { noEmptyInterfacesBench } from './bench.ts';

describe('no-empty-interfaces visitors', () => {
  itRegistersTypedVisitors(noEmptyInterfacesBench, ['TSInterfaceDeclaration']);
});

describe('no-empty-interfaces reports', () => {
  itReports(
    'reports once per empty interface on hot-interfaces',
    noEmptyInterfacesBench,
    'emptyInterface',
    HOT * 3,
  );
});
