import { test } from 'bun:test';
import { chdir } from 'node:process';
import { resolve } from 'node:path';
import { expectSeedOnly } from './support/runtime-transactions.ts';
import { useIsolatedTestDatabase } from 'agent-quality-gate/internal/presets/database/payload/tests/setup/testDatabase.ts';

chdir(resolve(import.meta.dir, '..'));
useIsolatedTestDatabase(import.meta.path);

test('reads migrated data in parallel database file A', expectSeedOnly);
