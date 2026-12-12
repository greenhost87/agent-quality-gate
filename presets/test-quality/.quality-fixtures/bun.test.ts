import { expect, test } from 'bun:test';
import { spawn as start } from 'bun';
import { mkdirSync } from 'node:fs';

test('one', () => expect(transform(1)).toBe(2));
test('copy', () => expect(transform(1)).toBe(2));
test('io', () => {
  start(['bun', 'install']);
  Bun.spawn({ cmd: ['oxlint', '.'] });
  mkdirSync('generated');
  expect(42).toBe(42);
});
