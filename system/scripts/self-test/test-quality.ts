import { join } from 'node:path';
import { profileTests } from '#system/distribution/test-quality/cost.js';
import { createCli, runCli } from '#system/process/command/command.js';
import { listLocalPresetPackTestNames } from '../self-verify/preset-pack-run.js';
import { withSourcePackageResolution } from '../source-package-resolution/source-package-resolution.js';
import { ROOT_TEST_PATHS } from './self-test.js';
import { lintTests } from '../self-verify/test-quality.js';

async function profilePackages() {
  const packages = await listLocalPresetPackTestNames(process.cwd());
  const profiles = new Map([['repository', await profileTests([...ROOT_TEST_PATHS], 'bun')]]);
  for (const name of packages) {
    // Match the database unit command without starting the Testcontainers suite.
    const paths =
      name === 'database'
        ? ['tests/system', 'tests/verify-committed-migrations.test.ts']
        : ['tests'];
    profiles.set(name, await profileTests(paths, 'bun', join(process.cwd(), 'presets', name)));
  }
  return profiles;
}

type AuditOptions = { json?: boolean; strict?: boolean; lintOnly?: boolean };

async function audit({ json, strict, lintOnly }: AuditOptions) {
  const diagnostics = await lintTests();
  const profiles = lintOnly
    ? new Map<string, Awaited<ReturnType<typeof profileTests>>>()
    : await withSourcePackageResolution(profilePackages);
  if (json) {
    process.stdout.write(
      JSON.stringify({ diagnostics, profiles: Object.fromEntries(profiles) }) + '\n',
    );
  } else {
    for (const entry of diagnostics)
      process.stdout.write(
        entry.file + ':' + String(entry.line) + ' ' + entry.rule + ' ' + entry.message + '\n',
      );
    process.stdout.write(String(diagnostics.length) + ' findings\n');
    for (const [name, data] of profiles)
      process.stdout.write(name + ' ' + JSON.stringify(data) + '\n');
  }
  if (
    strict &&
    (diagnostics.length ||
      [...profiles.values()].some((p) => Object.values(p.counts).some((n) => n > 0)))
  )
    process.exitCode = 1;
}

const cli = createCli('test:quality').option('--json').option('--strict').option('--lint-only');
await runCli(
  cli,
  process.argv.slice(2),
  'Usage: bun run test:quality [--lint-only] [--json] [--strict]',
  async () => audit(cli.opts<AuditOptions>()),
);
