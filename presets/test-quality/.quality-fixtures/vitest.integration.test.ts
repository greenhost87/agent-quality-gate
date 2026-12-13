import * as v from 'vitest';
import { execSync as run } from 'node:child_process';
v.it('one', () => {
  v.expect(value).not.toBeNull;
  run('git status');
  run('npm ci');
  v.expect(value).toEqual(value);
});
v.describe('context', () => {
  v.test('one', () => v.expect(transform(1)).toBe(2));
});
v.test('other context', () => v.expect(transform(1)).toBe(2));
