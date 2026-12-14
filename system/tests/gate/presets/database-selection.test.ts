import { expect, test } from 'bun:test';
import { preparePresetChecks } from '#system/gate/run/preset-preflight.ts';
import { streamResultFromVerifyResult } from '#system/gate/public-verify/verify-streams.ts';
import { resolvePresetContract } from '#system/presets/preset-catalog.ts';
import { applyPresetGateConfig } from '#system/presets/load-preset-gate-config.ts';

test.each([
  { driver: 'bun-sql', packages: [], source: 'system/database' },
  { driver: 'pg', packages: ['pg', '@types/pg'], source: 'pg' },
  { driver: 'postgres.js', packages: ['postgres'], source: 'postgres' },
])('selects only the $driver runtime and dependencies', async ({ driver, packages, source }) => {
  const config = { database: { engine: 'postgres', driver } };
  const contract = await resolvePresetContract(['database'], false, config);
  const names = contract.dependencies.map((dep) => dep.name);
  expect(names.filter((name) => ['pg', '@types/pg', 'postgres'].includes(name))).toEqual([
    ...packages,
  ]);
  const file = contract.files.find((entry) => entry.destination === 'system/database/driver.ts');
  expect(file?.absoluteSource).toEndWith('/payload/' + source + '/driver.ts');
  expect(contract.dependencies.some((dep) => dep.name === '@testcontainers/postgresql')).toBe(true);
  expect(contract.files.some((entry) => entry.absoluteSource.includes('/sqlite/payload/'))).toBe(
    false,
  );
  expect(contract.rules['database/sqlite-boundaries']).toBeUndefined();
  expect(contract.rules['database/sqlite-test-boundaries']).toBeUndefined();
  expect(contract.ignoreScripts).toContain('ssh2');
  if (driver === 'bun-sql') {
    expect(contract).toEqual(await resolvePresetContract(['database'], false));
  }
});

test('SQLite selects its own files and rules in the database preset', async () => {
  const options = { databaseDirectory: 'src/storage', testDatabasePath: 'tests/testDatabase.ts' };
  const config = { database: { engine: 'sqlite', ...options } };
  const contract = await resolvePresetContract(['database'], false, config);
  expect(contract).toEqual(
    await resolvePresetContract(['database'], false, {
      database: { ...config.database, driver: 'bun-sqlite' },
    }),
  );
  expect(contract.names).toEqual(['config', 'database']);
  expect(contract.dependencies.map((dep) => dep.name)).toEqual(['valibot']);
  expect(contract.ignoreScripts).toEqual([]);
  const files = contract.files.filter((entry) => entry.presetName === 'database');
  expect(files.map((entry) => entry.destination).sort()).toEqual([
    'database-examples.md',
    'scripts/sync-database-managed.ts',
    'system/database/connection.ts',
    'system/database/migrate.ts',
    'tests/setup/testDatabase.ts',
  ]);
  for (const file of files) {
    const payload =
      file.destination === 'scripts/sync-database-managed.ts' ? 'payload' : 'sqlite/payload';
    expect(file.absoluteSource).toEndWith(`/database/${payload}/${file.destination}`);
  }
  expect(contract.plugins.filter((plugin) => plugin.name === 'database')).toHaveLength(1);
  await applyPresetGateConfig(contract.rules, contract.activated, config);
  expect(contract.rules['database/dao-boundaries']).toBeUndefined();
  expect(contract.rules['database/test-database-boundaries']).toBeUndefined();
  expect(contract.rules['database/sqlite-boundaries']).toMatchObject({ options });
  expect(contract.rules['database/sqlite-test-boundaries']).toMatchObject({ options });
});

test.each([
  { engine: 'mysql', driver: 'pg', field: 'engine' },
  { engine: 'sqlite', driver: 'pg', field: 'driver' },
  { engine: 'postgres', driver: 'bun-sqlite', field: 'driver' },
  { engine: 'postgres', driver: null, field: 'driver' },
])('rejects $engine with $driver before file checks', async ({ engine, driver, field }) => {
  const result = await preparePresetChecks(
    '.',
    ['database'],
    { database: { engine, driver } },
    true,
  );
  if (!('exitCode' in result)) expect.unreachable();
  expect(result.exitCode).toBe(2);
  expect(streamResultFromVerifyResult(result).stderr).toContain('presets.database.' + field);
});
