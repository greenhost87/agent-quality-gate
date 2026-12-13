import { expect, test } from 'bun:test';

import { runRule } from '../support/run-rule.ts';

const rule = 'aqg/no-thin-forwarders';
const forbidden = 'Do not wrap calls in thin forwarder';

test.each(['object-property-arrow', 'object-method', 'nested-object-property'])(
  'no-thin-forwarders rejects %s',
  async (fixture) => {
    const result = await runRule(`no-thin-forwarders/invalid/${fixture}`, 'source.ts', rule);
    expect(result.join('\n')).toContain(forbidden);
  },
);
test.each(['object-property-with-logic', 'direct-member-call', 'exported-top-level-forwarder'])(
  'no-thin-forwarders allows %s',
  async (fixture) => {
    const result = await runRule(`no-thin-forwarders/valid/${fixture}`, 'source.ts', rule);
    expect(result).toEqual([]);
  },
);
