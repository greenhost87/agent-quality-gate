import type { Diagnostic, Options, Plugin } from '@oxlint/plugins';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { replayCreateOnceRule } from '#system/oxlint/rule-bench/bench-create-once-rule.js';

function diagnosticMessage(
  report: Diagnostic,
  messages: Record<string, string> | undefined,
): string {
  if (typeof report.message === 'string') return report.message;
  const template = report.messageId && messages?.[report.messageId];
  if (!template) throw new Error(`Missing rule message for ${report.messageId ?? 'unknown'}`);
  return template.replace(/\{\{\s*(\w+)\s*\}\}/gu, (_, key: string) => {
    if (!report.data || !Object.hasOwn(report.data, key))
      throw new Error(`Missing diagnostic data: ${key}`);
    return String(report.data[key]);
  });
}

type RuleInput = {
  cwd: string;
  entry: string;
  code: string;
  options?: Options;
};

// Use real Oxlint for rules that need its scope manager or directive handling.
export function ruleMessages(plugin: Plugin, ruleId: string, input: RuleInput): string[] {
  const { cwd, entry, code, options } = input;
  const [name, key] = ruleId.split('/');
  const rule = key && plugin.rules[key];
  if (!rule || name !== plugin.meta?.name) throw new Error(`Unknown rule: ${ruleId}`);
  const [result] = replayCreateOnceRule({
    ruleId,
    rule,
    cases: [
      {
        name: entry,
        cwd,
        filename: join(cwd, entry),
        code,
        options,
      },
    ],
  }).cases;
  if (!result) throw new Error(`Missing rule result for ${entry}`);
  return result.reports.map((report) => diagnosticMessage(report, rule.meta?.messages));
}

export function fixtureRuleRunner(plugin: Plugin, root: string) {
  return async (fixture: string, entry: string, ruleId: string, options?: Options) => {
    const cwd = join(root, fixture);
    const code = await readFile(join(cwd, entry), 'utf8');
    return ruleMessages(plugin, ruleId, { cwd, entry, code, options });
  };
}
