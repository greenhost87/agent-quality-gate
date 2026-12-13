import * as v from 'valibot';
import { createRequire } from 'node:module';
import { build as bunBuild } from 'bun';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'bun:test';
import type { Diagnostic } from '#system/gate/run/check-result.ts';
import {
  presentStructuredDiagnostics,
  VERIFY_FAILURE_LOG_RELATIVE_PATH,
  VERIFY_FAILURE_MAX_LINES,
} from '#system/gate/quality-gate-run/present-verify-failure.ts';
import { useTrackedTempDirectories } from '#system/tests/support/tracked-temp-directories.integration.ts';

type Presenter = { presentStructuredDiagnostics: typeof presentStructuredDiagnostics };
function isPresenter(value: object): value is Presenter {
  return (
    'presentStructuredDiagnostics' in value &&
    typeof value.presentStructuredDiagnostics === 'function'
  );
}
const { makeTempDirectory } = useTrackedTempDirectories();

test('the path prefix build shortens direct responses and keeps full paths in the log', async () => {
  const root = await makeTempDirectory('aqg-path-prefix-build-');
  const build = await bunBuild({
    entrypoints: [
      join(import.meta.dir, '../../../gate/quality-gate-run/present-verify-failure.ts'),
    ],
    target: 'bun',
    define: { AQG_PATH_PREFIXES: 'true' },
    outdir: root,
  });
  const bundle = build.outputs[0];
  if (!bundle) expect.unreachable('missing presentation bundle');
  const compiled = v.parse(v.looseObject({}), createRequire(import.meta.url)(bundle.path));
  if (!isPresenter(compiled)) expect.unreachable('missing bundled presenter');
  const prefix = 'app/components/features/very-long-feature-directory';
  const diagnostics = Array.from({ length: 12 }, (_, index) => ({
    source: 'test',
    ruleId: `rule-${String(index)}`,
    severity: 'error',
    message: 'detail',
    location: { path: `${prefix}/item-${String(index)}.tsx` },
  })) satisfies Diagnostic[];
  const budget = diagnostics.length + 2;
  const plain = await presentStructuredDiagnostics(root, { diagnostics }, budget);
  const compact = await compiled.presentStructuredDiagnostics(root, { diagnostics }, budget);
  expect(plain.text).not.toContain('@p1/');
  expect(compact.spillPath).toBeUndefined();
  expect(compact.text).toContain('Path prefixes');
  expect(compact.text.length).toBeLessThan(plain.text.length);
  for (const { ruleId, location } of diagnostics) {
    expect(compact.text).toContain(ruleId + ':');
    expect(compact.text).toContain(location.path.replace(prefix, '@p1'));
  }
  const spilled = await compiled.presentStructuredDiagnostics(root, { diagnostics });
  expect(spilled.text.split('\n').length).toBeLessThanOrEqual(VERIFY_FAILURE_MAX_LINES);
  expect(spilled.spillPath).toBe(VERIFY_FAILURE_LOG_RELATIVE_PATH);
  expect(spilled.full).toBe(plain.text);
  const logged = await readFile(join(root, VERIFY_FAILURE_LOG_RELATIVE_PATH), 'utf8');
  expect(logged).not.toContain('@p1/');
  expect(logged).not.toContain('Path prefixes');
  for (const { location, ruleId } of diagnostics) {
    const visible = spilled.text.includes(ruleId + ':');
    expect(logged.includes(location.path)).toBe(!visible);
  }
});
