import { resolve, join } from 'node:path';
import { expect, it } from 'bun:test';
import { resolvePackagedAssetsDirectory } from '#system/config/packaged-assets/packaged-assets.ts';

it('resolves assets only beside the consumer', () => {
  const system = resolve(import.meta.dir, '../../..');
  expect(resolvePackagedAssetsDirectory(system)).toBe(join(system, 'configs'));
  expect(() => resolvePackagedAssetsDirectory(join(system, 'tests'))).toThrow(
    /packaged Oxlint\/Fallow assets not found in/,
  );
});
