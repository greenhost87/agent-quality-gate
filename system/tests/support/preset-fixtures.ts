import { join } from 'node:path';

import { writeTextFile } from '#system/process/files/files.js';

export async function writePresetManifest(directory: string, name: string): Promise<void> {
  await writeTextFile(
    join(directory, 'manifest.json'),
    `${JSON.stringify(
      {
        name,
        requires: [],
        files: [],
        dependencies: [],
        oxlint: { nativePlugins: [], plugins: [], rules: {}, overrides: [] },
      },
      null,
      2,
    )}\n`,
  );
}
