import { resolve } from 'node:path';
import { lintFixtureFiles } from 'agent-quality-gate/testing/oxlint';
import { expect, test } from 'bun:test';

import { runRule } from './run-rule.ts';

const rule = 'bun-parse/no-raw-json-parse';
const jsonParseMessage = 'JSON.parse is banned outside tests.';
const jsonMethodMessage = 'Non-Bun .json() is banned outside tests.';
const unvalidatedBunJsonMessage = 'Pass Bun JSON into v.parse(Schema, raw) before use.';
const unvalidatedParseJsonMessage =
  'Parse JSON text with v.pipe(v.string(), v.parseJson(), Schema); do not stop at unknown.';

async function expectRejected(fixture: string, entry: string, message: string) {
  const result = await runRule(`no-raw-json-parse/invalid/${fixture}`, entry, rule);
  expect(result).toContain(message);
}

async function expectAllowed(fixture: string, entry: string) {
  const result = await runRule(`no-raw-json-parse/valid/${fixture}`, entry, rule);
  expect(result).toEqual([]);
}

test('no-raw-json-parse rejects JSON.parse outside allowlisted paths', async () => {
  await expectRejected('json-parse', 'utils.ts', jsonParseMessage);
});

test('no-raw-json-parse rejects response.json outside allowlisted paths', async () => {
  await expectRejected('response-json', 'app/client.ts', jsonMethodMessage);
});

test('no-raw-json-parse rejects JSON.parse inside an http helper', async () => {
  await expectRejected('http-home', 'http/parse-json-body.ts', jsonParseMessage);
});

test('no-raw-json-parse rejects unvalidated JSON returned from an http helper', async () => {
  await expectRejected('http-unvalidated', 'http/parse-json.ts', jsonParseMessage);
});

test('no-raw-json-parse allows JSON.parse under tests/', async () => {
  await expectAllowed('tests-home', 'tests/fixture-load.ts');
});

test('no-raw-json-parse rejects JSON.parse under scripts/', async () => {
  await expectRejected('scripts-home', 'scripts/load-config.ts', jsonParseMessage);
});

test('Bun JSON validation resolves aliases, declaration order and shadowed bindings', () => {
  const cases: Record<string, string[]> = {
    'valid/bun-file/system/config/load.ts': [],
    'valid/module-scope/system/config/load.ts': [],
    'valid/imported-file/system/config/load.ts': [],
    'valid/renamed-file-import/system/config/load.ts': [],
    'valid/bound-bun-file/system/config/load.ts': [],
    'valid/bound-imported-file/system/config/load.ts': [],
    'valid/bound-same-declaration/system/config/load.ts': [],
    'valid/bound-for-loop/system/config/load.ts': [],
    'valid/bound-module-closure/system/config/load.ts': [],
    'valid/bound-switch-case/system/config/load.ts': [],
    'invalid/unvalidated-bun-file/system/config/load.ts': [unvalidatedBunJsonMessage],
    'invalid/bound-unvalidated/system/config/load.ts': [unvalidatedBunJsonMessage],
    'invalid/unvalidated-stream/system/config/load.ts': [unvalidatedBunJsonMessage],
    'invalid/unrelated-file-json/system/config/load.ts': [jsonMethodMessage],
    'invalid/bound-shadowed/system/config/load.ts': [jsonMethodMessage],
    'invalid/bound-parameter-shadowed/system/config/load.ts': [jsonMethodMessage],
    'invalid/bound-import-shadowed/system/config/load.ts': [jsonMethodMessage],
    'invalid/bound-bun-shadowed/system/config/load.ts': [jsonMethodMessage],
    'invalid/bound-let/system/config/load.ts': [jsonMethodMessage],
  };
  const diagnostics = lintFixtureFiles(
    resolve(import.meta.dir, '../../../.quality-fixtures/no-raw-json-parse'),
    resolve(import.meta.dir, '../../fixtures/bun-parse/no-raw-json-parse.json'),
    Object.keys(cases),
  );
  for (const [entry, expected] of Object.entries(cases)) {
    expect(
      diagnostics(entry).map((report) => report.message),
      entry,
    ).toEqual(expected);
  }
});

test('no-raw-json-parse rejects bare v.parseJson text pipe', async () => {
  await expectRejected('bare-parse-json-text', 'http/parse-json.ts', unvalidatedParseJsonMessage);
});

test('no-raw-json-parse rejects const bare v.parseJson text pipe', async () => {
  await expectRejected('bare-parse-json-const', 'http/parse-json.ts', unvalidatedParseJsonMessage);
});

test('no-raw-json-parse rejects two-step bare v.parseJson text pipe', async () => {
  await expectRejected(
    'bare-parse-json-two-step',
    'system/config/load.ts',
    unvalidatedParseJsonMessage,
  );
});

test('no-raw-json-parse allows domain schema in v.parseJson text pipe', async () => {
  await expectAllowed('json-string-pipe', 'system/config/load.ts');
});
