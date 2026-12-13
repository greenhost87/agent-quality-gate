import { expect, test } from 'bun:test';
import { replayCreateOnceRule } from 'agent-quality-gate/testing/oxlint';
import { environmentBoundaries } from 'agent-quality-gate/internal/presets/config/oxlint/environment-boundaries.ts';

const ruleId = 'config/environment-boundaries';

test('skips a configured environment module instead of the default path', () => {
  const environmentPath = 'src/server/config/environment.ts';
  const input = {
    cwd: '/bench',
    code: 'export const token = process.env.TOKEN;\n',
    options: [{ environmentPath }],
  };
  const result = replayCreateOnceRule({
    ruleId,
    rule: environmentBoundaries,
    cases: [
      { ...input, name: 'configured-env-module', filename: '/bench/' + environmentPath },
      { ...input, name: 'default-env-module', filename: '/bench/system/config/environment.ts' },
    ],
  });
  expect(result.cases.map((item) => item.reports)).toMatchObject([
    [],
    [{ messageId: 'environment', data: { environmentPath } }],
  ]);
});

test('allows only NEXT_RUNTIME in instrumentation.ts', () => {
  const result = replayCreateOnceRule({
    ruleId,
    rule: environmentBoundaries,
    cases: [
      {
        name: 'instrumentation-next-runtime',
        filename: '/bench/instrumentation.ts',
        cwd: '/bench',
        code: "export async function register() { if (process.env.NEXT_RUNTIME === 'nodejs') await import('./node-only.ts'); }",
      },
      {
        name: 'instrumentation-other-env',
        filename: '/bench/instrumentation.ts',
        cwd: '/bench',
        code: 'export const token = process.env.API_TOKEN;\n',
      },
      {
        name: 'next-runtime-outside',
        filename: '/bench/system/orders/service.ts',
        cwd: '/bench',
        code: 'export const runtime = process.env.NEXT_RUNTIME;\n',
      },
    ],
  });
  const denied = {
    messageId: 'environment',
    data: { environmentPath: 'system/config/environment.ts' },
  };
  expect(result.cases.map((item) => item.reports)).toMatchObject([[], [denied], [denied]]);
});
