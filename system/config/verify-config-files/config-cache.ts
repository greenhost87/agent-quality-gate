import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { agentQualityGateHome } from '../agent-quality-gate-home.ts';
import { projectArtifactRunId } from '../project-artifacts.ts';

// Bump when rendering changes without a corresponding change in the inputs.
const FORMAT_VERSION = 2;

function readIfAvailable(path: string): Buffer | undefined {
  try {
    return readFileSync(path);
  } catch {
    return undefined;
  }
}

async function replaceFile(path: string, text: string): Promise<void> {
  const temporary = `${path}.${projectArtifactRunId()}.tmp`;
  try {
    await globalThis.Bun.write(temporary, text);
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

/** Only AQG's own cache can attest to the contents of an executable project config. */
export async function writeCachedConfig(
  basePath: string,
  inputs: object,
  render: () => string,
): Promise<string> {
  const input = JSON.stringify([FORMAT_VERSION, inputs]);
  const version = createHash('sha256').update(input).digest('hex');
  const path = join(dirname(basePath), version + '-' + basename(basePath));
  const key = createHash('sha256').update(path).digest('hex');
  const stampPath = join(agentQualityGateHome(), 'cache', 'verify-configs', key);
  const current = readIfAvailable(path);
  const stamp = current && readIfAvailable(stampPath)?.toString('utf8');
  const fingerprint = (contents: string | Uint8Array) =>
    createHash('sha256').update(input).update('\0').update(contents).digest('hex');
  if (current && stamp && stamp === fingerprint(current)) return path;

  const text = render();
  if (!current || !Buffer.from(text).equals(current)) await replaceFile(path, text);
  // A read-only AQG home only prevents reuse. The project config is already valid.
  await replaceFile(stampPath, fingerprint(text)).catch(() => undefined);
  return path;
}
