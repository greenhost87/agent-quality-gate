import { resolveSync, spawnSync } from 'bun';
import { dirname, join } from 'node:path';
import { parseOxlintJsonOutput } from '#system/gate/run/oxlint/json.js';

// One invocation for fixtures that depend on the host's scope manager or config.
export function lintFixtureFiles(cwd: string, configPath: string, entries: string[]) {
  const child = spawnSync({
    cmd: [
      join(dirname(resolveSync('oxlint/package.json', cwd)), 'bin/oxlint'),
      '--threads=1',
      '--format',
      'json',
      '--config',
      configPath,
      ...entries,
    ],
    cwd,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const result = parseOxlintJsonOutput(child.stdout.toString());
  if (
    !result.ok ||
    child.exitCode !== (result.output.diagnostics.length ? 1 : 0) ||
    result.output.number_of_files !== entries.length
  ) {
    throw new Error(
      `Failed to lint ${entries.length} files in ${cwd}: ${child.stderr.toString()}${child.stdout.toString()}`,
    );
  }
  for (const diagnostic of result.output.diagnostics) {
    if (!diagnostic.filename || !entries.includes(diagnostic.filename)) {
      throw new Error(`Unexpected Oxlint diagnostic: ${diagnostic.message}`);
    }
  }
  return (entry: string) => {
    if (!entries.includes(entry)) throw new Error(`Fixture not linted: ${entry}`);
    return result.output.diagnostics.filter((diagnostic) => diagnostic.filename === entry);
  };
}
