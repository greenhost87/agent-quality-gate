import { expect, test } from 'bun:test';

type LayoutCase<Options> = {
  title: string;
  options?: Options;
  files: [string, string][];
  messages?: string[];
};

export function testLayout<Options>(
  run: (fixture: string, entry: string, options?: Options) => Promise<string[]>,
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
