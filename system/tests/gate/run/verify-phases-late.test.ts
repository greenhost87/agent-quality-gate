import { describe, expect, it } from 'bun:test';

import { VERIFY_TIMING_ENV } from '#system/gate/run/verify-timing.ts';
import { setEnv } from '#system/gate/read-env/read-env.ts';
import { useIsolatedAgentQualityGateHome } from '#system/tests/support/isolated-home.ts';
import {
  runCleanProjectVerify,
  useExecuteVerifyProjects,
} from '#system/tests/support/execute-verify-fixture.ts';
import { expectVerifyFailureText } from '#system/tests/support/verify-assertions.ts';
import { verifyPresentedText } from '#system/tests/support/verify-result-text.ts';
import {
  debuggerDiagnostic,
  oxlintFailureResult,
  stubVerifyTools,
  deadExportCombinedFailureResult,
  emptyToolResult,
  fallowPhase,
  onlyFallow,
  recordFallowPhase,
} from './verify-phases-helpers.js';

useIsolatedAgentQualityGateHome();
const projects = useExecuteVerifyProjects();
const { createTypeScriptProject, runVerifyWithLauncher } = projects;

describe('verify phases late failures', () => {
  it('reports a hygiene failure before a complexity failure when both phases run', async () => {
    const phases: string[] = [];
    const { result } = await runCleanProjectVerify(projects, async (options) => {
      await Promise.resolve();
      recordFallowPhase(phases, options);
      if (options.name === 'fallow' && fallowPhase(options.args) === 'combined') {
        return deadExportCombinedFailureResult();
      }
      return emptyToolResult(options.args, options.name);
    });
    expectVerifyFailureText(result, 'unused-export');
    expect(verifyPresentedText(result)).not.toContain('tooComplex');
    expect(phases).toEqual(['combined']);
  });

  it.each([0, 1])('writes phase timings on verify exit %i', async (code) => {
    setEnv(VERIFY_TIMING_ENV, '1');
    try {
      const { result } = await runCleanProjectVerify(
        projects,
        stubVerifyTools(
          code === 1 ? { oxlint: () => oxlintFailureResult(debuggerDiagnostic()) } : {},
        ),
      );
      expect(result.exitCode).toBe(code);
      for (const field of [
        'verify-timing: fallow-cycles=',
        'fallow-boundaries=',
        'oxlint=',
        'fallow-hygiene=',
        'fallow-complexity=',
        'verify-timing: total=',
      ]) {
        expect(result.statusStderr).toContain(field);
      }
    } finally {
      setEnv(VERIFY_TIMING_ENV, undefined);
    }
  });

  it('fails high cyclomatic complexity without git health noise', async () => {
    const cwd = await createTypeScriptProject('high-complexity/src/index.ts');
    const result = await runVerifyWithLauncher(cwd, onlyFallow);
    const output = verifyPresentedText(result);
    expect(result.exitCode).toBe(1);
    expect(output.toLowerCase().includes('complexity')).toBe(true);
    expect(output.includes('hotspot:')).toBe(false);
    expect(output.includes('vital-signs:')).toBe(false);
  });
});
