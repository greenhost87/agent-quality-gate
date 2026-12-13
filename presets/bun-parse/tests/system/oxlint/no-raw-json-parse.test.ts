import {
  testRuleFixtures,
  expectLintMessages,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-fixtures.ts';
import { test } from 'bun:test';

import { runRule } from './run-rule.ts';

const rule = 'bun-parse/no-raw-json-parse';
const jsonMethodMessage = 'Non-Bun .json() is banned outside tests.';
const unvalidatedBunJsonMessage = 'Pass Bun JSON into v.parse(Schema, raw) before use.';

testRuleFixtures(runRule, rule, [
  {
    messages: ['JSON.parse is banned outside tests.'],
    entries: {
      'json-parse': 'utils.ts',
      'http-home': 'http/parse-json-body.ts',
      'http-unvalidated': 'http/parse-json.ts',
      'scripts-home': 'scripts/load-config.ts',
    },
  },
  {
    messages: ['Non-Bun .json() is banned outside tests.'],
    entries: { 'response-json': 'app/client.ts' },
  },
  {
    messages: [],
    entries: { 'tests-home': 'tests/fixture-load.ts', 'json-string-pipe': 'system/config/load.ts' },
  },
  {
    messages: [
      'Parse JSON text with v.pipe(v.string(), v.parseJson(), Schema); do not stop at unknown.',
    ],
    entries: {
      'bare-parse-json-text': 'http/parse-json.ts',
      'bare-parse-json-const': 'http/parse-json.ts',
      'bare-parse-json-two-step': 'system/config/load.ts',
    },
  },
]);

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
  expectLintMessages(import.meta.dir, rule, cases, true);
});
