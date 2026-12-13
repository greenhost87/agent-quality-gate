import {
  makeTrackedTempDirectory,
  removeTrackedTempDirectories,
} from './tracked-temp-directories.integration.ts';
import { afterAll, beforeAll, beforeEach } from 'bun:test';

import { getOptionalEnv, setEnv } from '#system/gate/read-env/read-env.js';

export function useIsolatedAgentQualityGateHome(): void {
  const homes: string[] = [];
  let home = '';
  let previousHome: string | undefined;

  beforeAll(async () => {
    home = await makeTrackedTempDirectory(homes, 'aqg-home-');
    previousHome = getOptionalEnv('AGENT_QUALITY_GATE_HOME');
    setEnv('AGENT_QUALITY_GATE_HOME', home);
  });

  beforeEach(() => {
    // Multiple files register isolated homes; re-bind so tests do not see another file's home.
    setEnv('AGENT_QUALITY_GATE_HOME', home);
  });

  afterAll(async () => {
    setEnv('AGENT_QUALITY_GATE_HOME', previousHome);
    await removeTrackedTempDirectories(homes);
  });
}
