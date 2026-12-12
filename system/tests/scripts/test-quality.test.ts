import { expect, test } from 'bun:test';
import { mutationBatches, reviewMatrix } from '#system/distribution/test-quality/mutations.ts';

test('mutation batches keep stable numbers across discovery order and repeated targets', () => {
  const files = ['c.test.ts', './a.test.ts', 'b.spec.ts', 'a.test.ts'];
  expect(mutationBatches(files, 2)).toEqual([
    { number: 1, targets: ['a.test.ts', 'b.spec.ts'] },
    { number: 2, targets: ['c.test.ts'] },
  ]);
  expect(() => mutationBatches([], 1)).toThrow('No test files');
});

test('review keeps a detector for every mutation and rejects incomplete evidence', () => {
  const complete = { status: 'complete', reasons: [] };
  const ids = ['one', 'two', 'three'];
  const matrix = {
    ...complete,
    candidates: ids,
    tests: ids.map((test_id, index) => ({
      test_id,
      kills: index === 1 ? ['a', 'b'] : [index === 0 ? 'a' : 'b'],
      unique_kills: [],
    })),
  };
  const report = {
    kind: 'mutation',
    completion: complete,
    runner: { name: 'bun-test' },
    summary: { counts: { killed: 2 } },
    kill_matrix: matrix,
    mutants: [
      { mutant_id: 'a', killing_tests: ['one', 'two'] },
      { mutant_id: 'b', killing_tests: ['two', 'three'] },
    ],
  };
  expect(reviewMatrix(JSON.stringify(report)).review).toEqual([
    { test: 'one', detected: 1, alsoDetectedBy: ['two'] },
    { test: 'three', detected: 1, alsoDetectedBy: ['two'] },
  ]);
  matrix.status = 'incomplete';
  expect(() => reviewMatrix(JSON.stringify(report))).toThrow('Incomplete mutation analysis');
});
