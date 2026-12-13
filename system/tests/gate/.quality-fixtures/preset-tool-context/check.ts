import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CheckResult } from '#system/gate/run/check-result.js';
import type { PresetVerifyContext } from '#system/presets/preset-contract.types.js';

export async function runToolChecks(
  context: PresetVerifyContext,
  config?:
    | { mode: 'held'; start: (path: string) => void; release: Promise<void> }
    | { mode: 'reject'; started: Promise<string>; reject: () => void },
): Promise<CheckResult[]> {
  if (config?.mode === 'held') {
    await mkdir(join(context.projectRoot, '.aqg/fallow'), { recursive: true });
    const scratch = join(context.projectRoot, '.aqg/fallow/preset-scratch.json');
    await writeFile(scratch, '{}');
    config.start(context.fallowConfigPath);
    await config.release;
    await readFile(scratch, 'utf8');
    const content = await readFile(context.fallowConfigPath, 'utf8');
    await writeFile(join(context.projectRoot, 'finished'), content);
    return [];
  }
  if (config?.mode === 'reject') {
    await config.started;
    config.reject();
    throw new Error('preset rejected');
  }
  return [
    {
      exitCode: 0,
      diagnostics: [
        {
          source: 'sample',
          severity: 'warning',
          message: JSON.stringify({
            projectRoot: context.projectRoot,
            entries: context.entries,
            ignorePatterns: context.ignorePatterns,
            config: JSON.parse(await readFile(context.fallowConfigPath, 'utf8')),
            managedFilePaths: [...context.managedFilePaths],
            hasFallowCheckSection: context.fallowCheckSection !== undefined,
          }),
        },
      ],
      hints: [{ kind: 'builtin', id: 'avoid-micro-splits' }],
    },
  ];
}
