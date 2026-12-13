import {
  itReports,
  itReplays,
  itRegistersTypedVisitors,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-replay.ts';
import { describe } from 'bun:test';

import { HOT } from 'agent-quality-gate/testing/oxlint';

import { noErrorInstanceInToThrowBench } from './bench.ts';

describe('no-error-instance-in-to-throw visitors', () => {
  itRegistersTypedVisitors(noErrorInstanceInToThrowBench, ['CallExpression']);
});

describe('no-error-instance-in-to-throw reports', () => {
  itReports(
    'reports once per error instance on hot-instances',
    noErrorInstanceInToThrowBench,
    'noErrorInstance',
    HOT,
  );

  itReplays(
    'reports rejects.toThrowError with an instance',
    noErrorInstanceInToThrowBench,
    [
      {
        name: 'rejects-instance',
        filename: '/bench/rejects.test.ts',
        code: 'await expect(run()).rejects.toThrowError(new TypeError("bad"));',
      },
    ],
    [['noErrorInstance']],
  );

  itReplays('allows class, message, and unrelated matchers', noErrorInstanceInToThrowBench, [
    {
      name: 'class-form',
      filename: '/bench/class-form.test.ts',
      code: 'expect(run()).toThrow(TypeError);',
    },
    {
      name: 'message-form',
      filename: '/bench/message-form.test.ts',
      code: "expect(run()).toThrow('bad');",
    },
    {
      name: 'unrelated',
      filename: '/bench/unrelated.test.ts',
      code: 'expect(run()).toBe(1);',
    },
  ]);
});
