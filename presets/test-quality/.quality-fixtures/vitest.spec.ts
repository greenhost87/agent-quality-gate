import { join } from 'node:path';
import { expect as check, it } from 'vitest';
import * as fs from 'node:fs/promises';
import { spawnSync } from 'child_process';
import { valid } from 'semver';
it('dependency', () => check(valid('1.0.0')).toBe('1.0.0'));
it('project value', () => check(valid(version())).toBe('1.0.0'));
it.each([1, 2])('missing matcher %i', (value) => check(value));
it('real', () => {
  check(value, 'custom message').toBeDefined();
  spawnSync('git', ['status']);
  fs.writeFile('file', 'content');
  check(join('one', 'two')).toBe('one/two');
  check(JSON.parse(JSON.stringify(input))).toEqual(input);
});
function local(spawnSync, check) {
  spawnSync();
  check(true).toBe(true);
  check(value);
}
