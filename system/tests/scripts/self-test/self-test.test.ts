import { describe, expect, it } from 'bun:test';

import { parseSelfTestArgs } from '#system/scripts/self-test/self-test.ts';

describe('parseSelfTestArgs', () => {
  it('defaults to unit mode', () => {
    expect(parseSelfTestArgs([])).toEqual({ mode: 'unit' });
  });

  it('accepts --integration', () => {
    expect(parseSelfTestArgs(['--integration'])).toEqual({ mode: 'integration' });
  });

  it('returns help for -h and --help', () => {
    expect(parseSelfTestArgs(['-h'])).toBe('help');
    expect(parseSelfTestArgs(['--help'])).toBe('help');
  });

  it('rejects unknown flags and positionals', () => {
    expect(() => parseSelfTestArgs(['--dry-run'])).toThrow();
    expect(() => parseSelfTestArgs(['extra'])).toThrow(/unexpected argument/);
  });
});
