import { cp } from 'node:fs/promises';
import { makeTrackedTempDirectory } from './tracked-temp-directories.integration.ts';

import { fixturePath } from './fixture-files.js';

export async function materializeFixture(
  fixtureRoot: string,
  prefix: string,
  caseName: string,
  tempDirectories: string[],
): Promise<string> {
  const directory = await makeTrackedTempDirectory(tempDirectories, prefix + caseName + '-');
  await cp(fixturePath(fixtureRoot, caseName), directory, { recursive: true });
  return directory;
}
