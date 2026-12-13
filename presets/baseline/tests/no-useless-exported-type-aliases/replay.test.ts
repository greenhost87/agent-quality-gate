import {
  itRegistersTypedVisitors,
  itReports,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-replay.ts';
import { describe } from 'bun:test';

import { HOT } from 'agent-quality-gate/testing/oxlint';

import { noUselessExportedTypeAliasesBench } from './bench.ts';
describe('no-useless-exported-type-aliases visitors', () => {
  itRegistersTypedVisitors(noUselessExportedTypeAliasesBench, ['ExportNamedDeclaration']);
});

describe('no-useless-exported-type-aliases reports', () => {
  itReports(
    'reports once per useless exported alias on hot-aliases',
    noUselessExportedTypeAliasesBench,
    'uselessAlias',
    HOT,
  );
});
