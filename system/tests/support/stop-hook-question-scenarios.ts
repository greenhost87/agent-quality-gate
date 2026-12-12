import { describe, expect, it } from 'bun:test';

import { failedGate, stopInput, transcriptPath } from './stop-hook-test-fixtures.js';

type QuestionToolStopScenarios<Output extends object> = {
  label: string;
  questionToolName: string;
  handleStop: (
    input: ReturnType<typeof stopInput>,
    options: { runGate: typeof failedGate },
  ) => Promise<Output>;
  expectFollowUp: (output: Output) => void;
};

export function describeQuestionToolStopScenarios<Output extends object>({
  label,
  questionToolName,
  handleStop,
  expectFollowUp,
}: QuestionToolStopScenarios<Output>): void {
  describe(label, () => {
    it(`skips follow-up when the last assistant transcript turn used ${questionToolName}`, async () => {
      const input = stopInput('askq', transcriptPath(questionToolName));
      expect(Object.keys(await handleStop(input, { runGate: failedGate }))).toEqual([]);
    });

    it(`still follows up when ${questionToolName} is not in the last assistant turn`, async () => {
      const input = stopInput('askq-later', transcriptPath('answered'));
      expectFollowUp(await handleStop(input, { runGate: failedGate }));
    });
  });
}
