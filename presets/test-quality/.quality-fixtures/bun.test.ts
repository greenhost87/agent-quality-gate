import { expect, test } from 'bun:test';
import { spawn as start } from 'bun';
import { mkdirSync } from 'node:fs';

test('one', () => expect(transform(1)).toBe(2));
test('copy', () => expect(transform(1)).toBe(2));
test('missing link', async () => {
  expect(await unlink(), 'Missing link');
  expect(revalidate).not.toHaveBeenCalled();
  expect.assertions(1);
  expect(result).toEqual(expect.any(String));
});
test('io', () => {
  start(['bun', 'install']);
  Bun.spawn({ cmd: ['oxlint', '.'] });
  mkdirSync('generated');
  expect(42).toBe(42);
});
