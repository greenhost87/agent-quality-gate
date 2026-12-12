import { JSONC } from 'bun';
import * as v from 'valibot';
import { ANALYZERS, analyzerPackages, analyzerVersion } from '#system/native-tools/analyzers.js';

const lockSchema = v.object({ packages: v.record(v.string(), v.array(v.unknown())) });

/** Embed only the pinned checksums used on this target. */
export function analyzerIntegrity(lock: string, platform: string): Record<string, string> {
  const { packages } = v.parse(lockSchema, JSONC.parse(lock));
  const result: Record<string, string> = {};
  for (const name of ANALYZERS) {
    for (const pkg of analyzerPackages(name, platform)) {
      const expected = pkg + '@' + analyzerVersion(name);
      const entry = packages[pkg];
      const sri = entry?.at(-1);
      if (entry?.[0] !== expected || typeof sri !== 'string' || !sri.startsWith('sha512-')) {
        throw new Error('Missing or outdated bun.lock checksum for ' + expected);
      }
      result[pkg] = sri;
    }
  }
  return result;
}
