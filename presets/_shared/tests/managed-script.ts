import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'bun:test';
import { parsePresetManifest } from 'agent-quality-gate/shared/verify';

export function testManagedScript(preset: string) {
  const name = 'sync-' + preset + '-managed.ts';
  test(name + ' matches all managed destinations in both manifests', async () => {
    const root = join(import.meta.dir, '../..');
    const script = await readFile(join(root, preset, 'payload/scripts', name), 'utf8');
    const expected = new Set<string>();
    for (const owner of ['config', preset]) {
      const manifest = await parsePresetManifest(join(root, owner, 'manifest.json'));
      for (const entry of manifest.files) {
        if (entry.exampleOnly === true) continue;
        expect(script).toContain("preset: '" + owner + "'");
        expect(script).toContain("destination: '" + entry.destination + "'");
        expected.add(entry.destination);
      }
    }
    const destinations = [...script.matchAll(/destination:\s*'([^']+)'/gu)].map(
      (match) => match[1],
    );
    expect(new Set(destinations)).toEqual(expected);
  });
}
