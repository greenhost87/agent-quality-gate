import {
  itReports,
  itReplays,
  itSkipsFile,
  itRegistersTypedVisitors,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-replay.ts';
import { describe } from 'bun:test';

import { modulePlacementBench } from './bench.ts';

describe('module-placement visitors', () => {
  itRegistersTypedVisitors(
    modulePlacementBench,
    ['Program'],
    [{ directories: ['system'], rootExceptions: {} }],
  );

  itSkipsFile('skips when directories are empty', modulePlacementBench, '/bench/system/orders.ts', [
    { directories: [], rootExceptions: {} },
  ]);
});

describe('module-placement reports', () => {
  itReports(
    'reports once for a misplaced module on hot-misplaced',
    modulePlacementBench,
    'placement',
    1,
  );

  itReplays('allows nested concern placement', modulePlacementBench, [
    {
      name: 'nested',
      filename: '/bench/system/orders/service.ts',
      cwd: '/bench',
      options: [{ directories: ['system'], rootExceptions: {} }],
      code: 'export function run(): void {}\n',
    },
  ]);
});
