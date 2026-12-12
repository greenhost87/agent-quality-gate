import { expect, test } from 'bun:test';
import { packagedAssetsDirectory, readOxlintConfig } from 'agent-quality-gate/shared/verify';

test('assets baseline keeps native no-useless-catch enabled', () => {
  const config = readOxlintConfig(packagedAssetsDirectory());
  expect(config.rules?.['no-useless-catch']).toBe('error');
});
