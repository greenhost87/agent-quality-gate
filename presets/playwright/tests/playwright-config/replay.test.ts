import {
  itReports,
  itReplays,
  itSkipsFile,
  itRegistersTypedVisitors,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-replay.ts';
import { describe, expect, it } from 'bun:test';
import { replayCreateOnceRule } from 'agent-quality-gate/testing/oxlint';

import { playwrightConfigBench } from './bench.ts';

describe('playwright-config visitors', () => {
  itRegistersTypedVisitors(playwrightConfigBench, ['ExportDefaultDeclaration']);

  itSkipsFile(
    'skips non-config files without scanning',
    playwrightConfigBench,
    '/bench/tests/e2e/visualizer.pw.ts',
  );
});

describe('playwright-config reports', () => {
  itReports(
    'reports missing baseURL and webServer on hot-incomplete-config',
    playwrightConfigBench,
    'required',
    1,
  );

  itReplays('allows a complete config', playwrightConfigBench, [
    {
      name: 'complete',
      filename: '/bench/playwright.config.ts',
      cwd: '/bench',
      code: 'export default { use: { baseURL: "http://localhost:3000" }, webServer: { command: "bun run dev", url: "http://localhost:3000" } };\n',
    },
  ]);

  it('checks the file selected by configPath', () => {
    const result = replayCreateOnceRule({
      ...playwrightConfigBench,
      cases: [
        {
          name: 'selected-config',
          filename: '/bench/web/browser-test.config.ts',
          cwd: '/bench',
          options: [{ configPath: 'web/browser-test.config.ts' }],
          code: 'export default { use: {} };',
        },
        {
          name: 'another-config',
          filename: '/bench/playwright.config.ts',
          cwd: '/bench',
          options: [{ configPath: 'web/browser-test.config.ts' }],
          code: 'export default { use: {} };',
        },
      ],
    });
    expect(result.cases[0]?.reports[0]?.messageId).toBe('required');
    expect(result.cases[1]?.reports).toEqual([]);
  });
});
