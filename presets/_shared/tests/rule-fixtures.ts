import { resolve } from 'node:path';
import { lintFixtureFiles } from 'agent-quality-gate/testing/oxlint';
import { expect, test } from 'bun:test';

type FixtureGroup = {
  messages: string[];
  entries: Record<string, string>;
};

export function testRuleFixtures<Rule extends string>(
  run: (fixture: string, entry: string, rule: Rule) => Promise<string[]>,
  rule: Rule,
  groups: FixtureGroup[],
): void {
  const name = rule.slice(rule.indexOf('/') + 1);
  for (const { messages, entries } of groups) {
    const kind = messages.length ? 'invalid' : 'valid';
    test(name + ' ' + (messages.join(' ') || 'accepts valid files'), async () => {
      for (const [fixture, entry] of Object.entries(entries)) {
        const result = await run(name + '/' + kind + '/' + fixture, entry, rule);
        if (!messages.length) expect(result, fixture).toEqual([]);
        for (const message of messages) expect(result, fixture).toContain(message);
      }
    });
  }
}

export function expectLintMessages(
  directory: string,
  rule: string,
  cases: Record<string, string[]>,
  exact: boolean,
) {
  const name = rule.slice(rule.indexOf('/') + 1);
  const diagnostics = lintFixtureFiles(
    resolve(directory, '../../../.quality-fixtures', name),
    resolve(directory, '../../fixtures', rule + '.json'),
    Object.keys(cases),
  );
  for (const [entry, expected] of Object.entries(cases)) {
    const messages = diagnostics(entry).map((report) => report.message);
    if (exact || expected.length === 0) expect(messages, entry).toEqual(expected);
    else for (const message of expected) expect(messages, entry).toContain(message);
  }
}
