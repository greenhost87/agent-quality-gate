import { expect, test } from 'bun:test';
import { normalizeGlobalQualityGateConfig } from '#system/config/global-config/global-config.ts';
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
  if (driver === 'bun-sql') {
    expect(contract).toEqual(await resolvePresetContract(['database'], false));
  }
});

test('SQLite uses the legacy runtime, path rules and dependencies without a deprecation warning', async () => {
  const options = { databaseDirectory: 'src/storage' };
  const config = { database: { engine: 'sqlite', ...options } };
  const contract = await resolvePresetContract(['database'], false, config);
  expect(contract).toEqual(await resolvePresetContract(['database-sqlite'], false));
  expect(contract.dependencies.map((dep) => dep.name)).toEqual(['valibot']);
  await applyPresetGateConfig(contract.rules, contract.activated, config);
  expect(contract.rules['database-sqlite/boundaries']).toMatchObject({ options });
  const project = { root: '/example', entries: ['src/index.ts'] };
  const parsed = normalizeGlobalQualityGateConfig({
    projects: [
      { ...project, presets: config },
      { ...project, root: '/legacy', presets: ['database-sqlite'] },
    ],
  });
  expect(parsed.projects[0]?.warnings).toEqual([]);
  expect(parsed.projects[1]?.warnings.join(' ')).toContain('presets.database.engine: sqlite');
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
