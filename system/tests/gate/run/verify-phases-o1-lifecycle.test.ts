import { rejects } from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'bun:test';

import { executeVerify } from '#system/gate/run/execute-verify.ts';
import { useIsolatedAgentQualityGateHome } from '#system/tests/support/isolated-home.ts';
import { useExecuteVerifyProjects } from '#system/tests/support/execute-verify-fixture.ts';
import {
  configArgOf,
  deadExportCombinedFailureResult,
  debuggerDiagnostic,
  emptyToolResult,
  fallowPhase,
  fixtureVerifyRequest,
  oxlintFailureResult,
} from './verify-phases-helpers.js';
import { expectVerifyFailureText } from '#system/tests/support/verify-assertions.ts';
import { verifyPresentedText } from '#system/tests/support/verify-result-text.ts';

useIsolatedAgentQualityGateHome();
const { sharedCleanProject } = useExecuteVerifyProjects();

describe('verify phases O1 lifecycle', () => {
  it('holds oxlint until the shared combined run resolves green cycles', async () => {
    const cwd = await sharedCleanProject();
    const combined = Promise.withResolvers<undefined>();
    const started = Promise.withResolvers<string>();
    const calls: string[] = [];
    const verify = executeVerify(fixtureVerifyRequest(cwd), async (options) => {
      const phase = options.name === 'fallow' ? fallowPhase(options.args) : options.name;
      calls.push(phase);
      if (phase === 'combined') {
        started.resolve(configArgOf(options) ?? '');
        await combined.promise;
      }
      return emptyToolResult(options.args, options.name);
    });
    try {
      const path = await started.promise;
      expect(existsSync(path)).toBe(true);
      expect(calls).toEqual(['combined']);
    } finally {
      combined.resolve(undefined);
    }
    expect((await verify).exitCode).toBe(0);
    expect(calls.toSorted()).toEqual(['combined', 'dupes', 'oxlint']);
  });

  it('reports an Oxlint failure before Fallow hygiene and complexity findings', async () => {
    const cwd = await sharedCleanProject();
    const result = await executeVerify(fixtureVerifyRequest(cwd), async (options) => {
      if (options.name === 'oxlint')
        return Promise.resolve(oxlintFailureResult(debuggerDiagnostic()));
      if (fallowPhase(options.args) === 'combined')
        return Promise.resolve(deadExportCombinedFailureResult());
      return emptyToolResult(options.args, options.name);
    });
    expectVerifyFailureText(result, 'no-debugger');
    expect(verifyPresentedText(result)).not.toContain('unused-export');
    expect(verifyPresentedText(result)).not.toContain('tooComplex');
  });

  it('propagates a rejected combined run before any later stage starts', async () => {
    const cwd = await sharedCleanProject();
    const calls: string[] = [];
    await rejects(
      executeVerify(fixtureVerifyRequest(cwd), async (options) => {
        calls.push(options.name);
        return Promise.reject(new Error('combined failed'));
      }),
      /combined failed/,
    );
    expect(calls).toEqual(['fallow']);
  });
});
