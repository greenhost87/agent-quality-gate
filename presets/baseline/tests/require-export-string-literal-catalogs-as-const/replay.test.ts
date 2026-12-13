import {
  itRegistersTypedVisitors,
  itReports,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-replay.ts';
import { describe } from 'bun:test';

import { HOT } from 'agent-quality-gate/testing/oxlint';

import { requireExportStringLiteralCatalogsAsConstBench } from './bench.ts';
describe('require-export-string-literal-catalogs-as-const visitors', () => {
  itRegistersTypedVisitors(requireExportStringLiteralCatalogsAsConstBench, [
    'ExportNamedDeclaration',
  ]);
});

describe('require-export-string-literal-catalogs-as-const reports', () => {
  itReports(
    'reports once per non-const catalog on hot-catalogs',
    requireExportStringLiteralCatalogsAsConstBench,
    'invalid',
    HOT,
  );
});
