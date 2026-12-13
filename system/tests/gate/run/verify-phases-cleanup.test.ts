import { rejects } from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'bun:test';
import {
  configArgOf,
  emptyToolResult,
  fixtureVerifyRequest,
  oxlintStderrResult,
  stubVerifyTools,
} from './verify-phases-helpers.js';

import { executeVerify } from '#system/gate/run/execute-verify.ts';
import { useIsolatedAgentQualityGateHome } from '#system/tests/support/isolated-home.ts';
import {
  runCleanProjectVerify,
  useExecuteVerifyProjects,
} from '#system/tests/support/execute-verify-fixture.ts';
import { checkPresentedText } from '#system/tests/support/verify-result-text.ts';

useIsolatedAgentQualityGateHome();
const projects = useExecuteVerifyProjects();
const { sharedCleanProject } = projects;

describe('verify tool failures', () => {
  it('surfaces the type-aware timeout hint', async () => {
    const { result } = await runCleanProjectVerify(
      projects,
      stubVerifyTools({ oxlint: () => oxlintStderrResult(1, 'hint:type-aware-timeout\n') }),
    );

    expect(result.exitCode).toBe(1);
    expect(checkPresentedText(result)).toContain('hint:type-aware-timeout');
    expect(result.statusStderr ?? '').toContain('hint:type-aware-timeout');
  });

  it('removes both temporary fix configs when the second fixer throws', async () => {
    const cwd = await sharedCleanProject();
    const configs: string[] = [];
    await rejects(
      executeVerify(
        { ...fixtureVerifyRequest(cwd), autoFix: { oxlint: true, fallow: true } },
        async (options) => {
          const path = configArgOf(options);
          if (!path || !existsSync(path)) throw new Error('Missing fix config');
          configs.push(path);
          if (options.name === 'fallow') return Promise.reject(new Error('fallow fix failed'));
          return emptyToolResult(options.args, options.name);
        },
      ),
      /fallow fix failed/,
    );
    expect(configs).toHaveLength(2);
    for (const path of configs) expect(existsSync(path), path).toBe(false);
  });
});
