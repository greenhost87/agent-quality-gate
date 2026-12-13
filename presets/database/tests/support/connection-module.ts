import * as v from 'valibot';
import { createRequire } from 'node:module';
import type { SQL } from 'bun';

type ConnectionModule = {
  sql: SQL;
  getDatabaseGeneration: () => number;
  closeDatabase: () => Promise<void>;
};

function isConnectionModule(value: object): value is ConnectionModule {
  return (
    'sql' in value &&
    typeof value.sql === 'function' &&
    'getDatabaseGeneration' in value &&
    typeof value.getDatabaseGeneration === 'function' &&
    'closeDatabase' in value &&
    typeof value.closeDatabase === 'function'
  );
}

// Resolve both the shipped module and isolated copies with their own module identities.
export function loadConnection(path: string): ConnectionModule {
  const loaded: unknown = createRequire(import.meta.url)(path);
  if (!v.is(v.looseObject({}), loaded) || !isConnectionModule(loaded))
    throw new Error('Invalid connection module at ' + path);
  return loaded;
}
