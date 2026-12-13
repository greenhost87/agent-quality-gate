import { beforeAll } from 'bun:test';
import { join } from 'node:path';

import { agentQualityGateHome } from '#system/config/agent-quality-gate-home.js';
import type { QualityGateRun } from '#system/gate/quality-gate-run/quality-gate-run.js';
import { projectConfig, writeYamlConfig } from './config-fixtures.js';
import { useIsolatedAgentQualityGateHome } from './isolated-home.js';

export function useConfiguredWorkspace(): void {
  useIsolatedAgentQualityGateHome();
  beforeAll(async () => {
    const cwd = agentQualityGateHome();
    await writeYamlConfig(cwd, projectConfig(cwd));
  });
}

export function stopInput(sessionId: string, transcriptPath = '') {
  return {
    cwd: agentQualityGateHome(),
    session_id: sessionId,
    transcript_path: transcriptPath,
    stop_hook_active: false,
  };
}

export async function failedGate(cwd: string): Promise<QualityGateRun> {
  return Promise.resolve<QualityGateRun>({
    kind: 'ran',
    projectRoot: cwd,
    result: {
      exitCode: 1,
      diagnostics: [
        {
          source: 'oxlint',
          severity: 'error',
          ruleId: 'no-debugger',
          message: 'Unexpected debugger statement.',
          location: { path: 'src/index.ts', line: 1, column: 1 },
        },
      ],
    },
  });
}

export async function passedGate(cwd: string): Promise<QualityGateRun> {
  return Promise.resolve<QualityGateRun>({
    kind: 'ran',
    projectRoot: cwd,
    result: { exitCode: 0, diagnostics: [] },
  });
}

export function transcriptPath(name: string): string {
  return join(
    import.meta.dir,
    '../../..',
    'adapters/hooks/tests/.quality-fixtures',
    name + '.jsonl',
  );
}
