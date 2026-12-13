import { expect, test } from 'bun:test';

import type { fixtureRuleRunner } from 'agent-quality-gate/testing/oxlint';

type LayoutOptions = Record<string, string[] | Record<string, string[]> | Record<string, number>>;

export type LayoutRunner<Options> = (
  fixture: string,
  entry: string,
  options?: Options,
) => Promise<string[]>;

export function layoutRunner(run: ReturnType<typeof fixtureRuleRunner>, ruleId: string) {
  return async (fixture: string, entry: string, options?: LayoutOptions) =>
    run(fixture, entry, ruleId, options ? [options] : []);
}

type LayoutCase<Options> = {
  title: string;
  options?: Options;
  files: [string, string][];
  messages?: string[];
};

export function testLayout<Options>(
  run: LayoutRunner<Options>,
  cases: LayoutCase<Options>[],
): void {
  for (const { title, options, files, messages } of cases) {
    test(title, async () => {
      for (const [fixture, entry] of files) {
        const result = await run(fixture, entry, options);
        if (messages) {
          for (const message of messages) expect(result, entry).toContain(message);
        } else expect(result, entry).toEqual([]);
      }
    });
  }
}
