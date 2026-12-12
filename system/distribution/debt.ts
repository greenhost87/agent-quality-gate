import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import * as v from 'valibot';
import { agentQualityGateHome } from '../config/agent-quality-gate-home.js';
import type { Diagnostic } from '../gate/run/check-result.js';

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}
function fingerprint(item: Diagnostic) {
  return digest(
    JSON.stringify([
      item.source,
      item.ruleId,
      item.severity,
      item.message,
      item.location,
      item.related,
      item.groupLocation,
      ...(item.ruleId === 'typescript/tsconfig-error' ? [item.help] : []),
    ]),
  );
}
const Snapshot = v.object({ version: v.literal(1), root: v.string(), keys: v.array(v.string()) });
export async function compareDebt(
  root: string,
  items: readonly Diagnostic[],
  save: boolean,
  home = agentQualityGateHome(),
) {
  const path = join(home, 'debt', digest(root) + '.json');
  if (save) {
    await mkdir(dirname(path), { recursive: true });
    const tmp = path + '.' + crypto.randomUUID();
    await writeFile(tmp, JSON.stringify({ version: 1, root, keys: items.map(fingerprint) }), {
      flag: 'wx',
      mode: 0o600,
    });
    await rename(tmp, path);
    return { known: items.length, resolved: 0, diagnostics: [] };
  }
  const snapshot = v.parse(
    v.pipe(v.string(), v.parseJson(), Snapshot),
    await readFile(path, 'utf8'),
  );
  if (snapshot.root !== root) throw new Error('Snapshot belongs to a different project');
  const counts = new Map<string, number>();
  for (const key of snapshot.keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  const diagnostics = items.filter((item) => {
    const key = fingerprint(item);
    const count = counts.get(key) ?? 0;
    if (count === 0) return true;
    counts.set(key, count - 1);
    return false;
  });
  const known = items.length - diagnostics.length;
  return { known, resolved: snapshot.keys.length - known, diagnostics };
}
