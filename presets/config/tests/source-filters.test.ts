import { expect, test } from 'bun:test';

import {
  createBenchRuleContext,
  replayCreateOnceRule,
  requireCreateOnceRule,
} from 'agent-quality-gate/testing/oxlint';

import { environmentBoundaries } from '../oxlint/environment-boundaries.ts';
import { noTrivialValibotSchemaAlias } from '../oxlint/no-trivial-valibot-schema-alias.ts';
import { noValibotCustom } from '../oxlint/no-valibot-custom.ts';

const env = { ruleId: 'config/environment-boundaries', rule: environmentBoundaries };
const alias = {
  ruleId: 'config/no-trivial-valibot-schema-alias',
  rule: noTrivialValibotSchemaAlias,
};
const custom = { ruleId: 'config/no-valibot-custom', rule: noValibotCustom };

for (const { ruleId, rule, code, messageId } of [
  {
    ...env,
    code: String.raw`const token = proc\u0065ss.env.TOKEN;`,
    messageId: 'environment',
  },
  {
    ...custom,
    code: String.raw`import * as v from 'valibot'; v.cu\u0073tom(() => true);`,
    messageId: 'custom',
  },
  {
    ...custom,
    code: "import { custom as build } from '\\x76alibot/schemas';",
    messageId: 'customImport',
  },
  {
    ...alias,
    code: String.raw`import * as v from 'val\x69bot'; export const Name = v.string();`,
    messageId: 'trivialAlias',
  },
]) {
  test(`${ruleId} detects escaped names for ${messageId} after an unrelated file`, () => {
    const file = { filename: '/bench/system/orders/service.ts', cwd: '/bench' };
    const result = replayCreateOnceRule({
      ruleId,
      rule,
      cases: [
        { ...file, name: 'unrelated', code: 'const x = 1;' },
        { ...file, name: 'escaped', code },
      ],
    });
    expect(result.cases[0]?.reports).toEqual([]);
    expect(result.cases[1]?.reports.map((report) => report.messageId)).toEqual([messageId]);
  });
}

const unrelated = "import { custom } from 'other'; export const digits = /\\d+/;";
for (const { rule, ruleId, sources } of [
  {
    ...env,
    sources: [
      "import { getRequiredEnv } from '@/system/config/environment'; export const token = getRequiredEnv('API_TOKEN');",
    ],
  },
  { ...alias, sources: [unrelated] },
  {
    ...custom,
    sources: [unrelated, "import * as v from 'valibot'; export const Name = v.string();"],
  },
]) {
  test(ruleId + ' skips unrelated sources before reading the AST', () => {
    const context = createBenchRuleContext(ruleId);
    Object.defineProperty(context.sourceCode, 'ast', {
      get() {
        throw new Error('Unexpected AST access');
      },
    });
    const visitors = requireCreateOnceRule(rule)(context);
    expect(visitors.Program).toBeUndefined();
    for (const source of sources) {
      context.state.code = source;
      expect(visitors.before?.()).toBe(false);
    }
    expect(context.state.reports).toEqual([]);
  });
}
