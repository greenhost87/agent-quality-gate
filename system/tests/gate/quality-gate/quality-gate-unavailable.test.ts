import { join } from 'node:path';
import { writeTextFile } from '#system/process/files/files.ts';

import { describe, expect, it } from 'bun:test';
import { useIsolatedAgentQualityGateHome } from '#system/tests/support/isolated-home.ts';
import {
  executeQualityGateForCwd,
  followUpForSettledResult,
  toolOutput,
} from '#system/gate/quality-gate-run/quality-gate-run.ts';
import { useTrackedTempDirectories } from '#system/tests/support/tracked-temp-directories.integration.ts';

useIsolatedAgentQualityGateHome();

const { makeTempDirectory } = useTrackedTempDirectories();
describe('quality gate internal unavailability', () => {
  it('treats invalid global config shape as unconfigured instead of unavailable', async () => {
    const cwd = await makeTempDirectory('aqg-unavailable-project-');
    const configPath = join(cwd, 'config.yaml');
    await writeTextFile(configPath, 'projects: true\n');

    const run = await executeQualityGateForCwd(cwd, { configPath });
    expect(run.kind).toBe('skipped');
    if (run.kind !== 'skipped') {
      return;
    }
    expect(run.message).toContain('No configured agent-quality-gate project');

    const text = await toolOutput(run);
    expect(text).toContain('No configured agent-quality-gate project');
    expect(text.toLowerCase()).not.toContain('unavailable');
    expect(await followUpForSettledResult(run)).toBeUndefined();
  });
});
