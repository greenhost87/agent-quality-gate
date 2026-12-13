import {
  itRegistersTypedVisitors,
  itReports,
  itSkipsFile,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-replay.ts';
import { describe } from 'bun:test';

import { HOT } from 'agent-quality-gate/testing/oxlint';

import { noRuntimeInTypesFilesBench } from './bench.ts';
describe('no-runtime-in-types-files visitors', () => {
  itRegistersTypedVisitors(noRuntimeInTypesFilesBench, ['Program']);

  itSkipsFile(
    'skips non-type files without scanning',
    noRuntimeInTypesFilesBench,
    '/bench/file.ts',
  );
});

describe('no-runtime-in-types-files reports', () => {
  itReports(
    'reports runtime leaks on hot-types-file',
    noRuntimeInTypesFilesBench,
    'invalid',
    HOT * 2,
  );
});
