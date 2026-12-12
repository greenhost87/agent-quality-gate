import { expect, test } from 'bun:test';

import { runRule } from './run-rule.ts';

const rule = 'bun-parse/scripts-boundaries';
const scriptsImportMessage =
  'Configured script directories are CLI-only; move shared parse helpers to production modules.';

async function expectRejected(fixture: string, entry: string) {
  const result = await runRule(`scripts-boundaries/invalid/${fixture}`, entry, rule);
  expect(result).toContain(scriptsImportMessage);
}

async function expectAllowed(fixture: string, entry: string) {
  const result = await runRule(`scripts-boundaries/valid/${fixture}`, entry, rule);
  expect(result).toEqual([]);
}

test('scripts-boundaries rejects @/scripts imports outside scripts/', async () => {
  await expectRejected('alias-import', 'app/load.ts');
});

test('scripts-boundaries rejects relative scripts imports outside scripts/', async () => {
  await expectRejected('relative-import', 'app/load.ts');
});

test('scripts-boundaries rejects export-from scripts outside scripts/', async () => {
  await expectRejected('export-from', 'app/load.ts');
});

test('scripts-boundaries rejects dynamic import of scripts outside scripts/', async () => {
  await expectRejected('dynamic-import', 'app/load.ts');
});

test('scripts-boundaries allows imports inside scripts/', async () => {
  await expectAllowed('scripts-internal', 'scripts/load-config.ts');
});

test('scripts-boundaries allows non-scripts imports outside scripts/', async () => {
  await expectAllowed('non-scripts', 'app/load.ts');
});

test('scripts-boundaries allows scripts imports from tests/', async () => {
  await expectAllowed('tests-import', 'tests/load.test.ts');
});
