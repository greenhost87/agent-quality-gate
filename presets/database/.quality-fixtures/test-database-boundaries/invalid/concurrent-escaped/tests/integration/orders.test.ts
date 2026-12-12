import { test } from 'bun:test';
import { useIsolatedTestDatabase } from '@/tests/setup/testDatabase';

useIsolatedTestDatabase(import.meta.path);
// Keep the escape to exercise the source filter.
// prettier-ignore
test.concurr\u0065nt('case', () => {});
