import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { parseSync } from 'oxc-parser';
import * as v from 'valibot';
import { standalonePackageRoot } from '#system/distribution/standalone-runtime.js';

function isParser(value: unknown): value is { parseSync: typeof parseSync } {
  return v.is(v.object({ parseSync: v.function() }), value);
}

// Load the native binding from AQG's runtime, including in the standalone executable.
export function loadOxcParser() {
  const runtime = standalonePackageRoot();
  const load = createRequire(
    runtime === undefined ? import.meta.url : join(runtime, 'package.json'),
  );
  const parser: unknown = load('oxc-parser');
  if (!isParser(parser)) throw new Error('Invalid oxc-parser installation');
  return parser;
}
