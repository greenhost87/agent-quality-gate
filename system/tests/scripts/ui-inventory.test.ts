import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { playwrightLinks } from '#system/gate/run/ui-inventory/links.js';

test('Playwright links belong to tests, including negative assertions', () => {
  const root = join(import.meta.dir, '.quality-fixtures/ui-inventory');
  const { links, scenarios } = playwrightLinks(root);
  expect([...scenarios]).toEqual(['auth.login']);
  expect([...links].sort()).toEqual(['hidden', 'save', 'second']);
  expect(() => playwrightLinks(root, 'invalid')).toThrow('broken.pw.ts');
});
