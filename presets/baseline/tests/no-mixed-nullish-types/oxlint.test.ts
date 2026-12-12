import { expect, test } from 'bun:test';

import { runRule } from '../support/run-rule.ts';

const rule = 'aqg/no-mixed-nullish-types';

test('rejects direct mixed types and optional nullish values across declarations', async () => {
  const result = await runRule('no-mixed-nullish-types/invalid', 'source.ts', rule);
  expect(result).toHaveLength(29);
  expect(result.join('\n')).toContain('null, optional');
  expect(result.join('\n')).toContain('optional, void');
  expect(result.join('\n')).toContain('null, undefined');
});

test('allows single absence forms and keeps optional separate from nested values', async () => {
  const result = await runRule('no-mixed-nullish-types/valid', 'source.ts', rule);
  expect(result).toEqual([]);
});
