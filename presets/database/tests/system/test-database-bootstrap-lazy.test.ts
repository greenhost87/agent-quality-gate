import { expect, test } from 'bun:test';
import { getOptionalEnv } from '@/system/config/environment';

import 'agent-quality-gate/internal/presets/database/payload/tests/setup/testDatabase.bootstrap.ts';
import 'agent-quality-gate/internal/presets/database/payload/tests/setup/testDatabase.ts';
test('loading managed test setup modules does not require or set DATABASE_URL', () => {
  expect(getOptionalEnv('DATABASE_URL')).toBeUndefined();
});
