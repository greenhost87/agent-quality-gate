import {
  itRegistersTypedVisitors,
  itReports,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-replay.ts';
import { describe } from 'bun:test';

import { HOT } from 'agent-quality-gate/testing/oxlint';

import { noManualExportedStringLiteralUnionsBench } from './bench.ts';
describe('no-manual-exported-string-literal-unions visitors', () => {
  itRegistersTypedVisitors(noManualExportedStringLiteralUnionsBench, ['ExportNamedDeclaration']);
});

describe('no-manual-exported-string-literal-unions reports', () => {
  itReports(
    'reports once per manual string literal union on hot-unions',
    noManualExportedStringLiteralUnionsBench,
    'manual',
    HOT,
  );
});
