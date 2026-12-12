import { expect, test } from 'bun:test';

import { getOptionalEnv, setEnv } from '#system/gate/read-env/read-env.ts';
import { isBunTestParallelEnabled } from '#system/scripts/self-test/bun-test-parallel.ts';

test('AQG_TEST_PARALLEL=0 switches repository and preset tests to sequential execution', () => {
  const previous = getOptionalEnv('AQG_TEST_PARALLEL');
  try {
    setEnv('AQG_TEST_PARALLEL', undefined);
    expect(isBunTestParallelEnabled()).toBe(true);
    setEnv('AQG_TEST_PARALLEL', '0');
    expect(isBunTestParallelEnabled()).toBe(false);
  } finally {
    setEnv('AQG_TEST_PARALLEL', previous);
  }
});
