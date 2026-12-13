import { expect, test } from 'vitest';

test.each([1, 2, 1])('sum %i', (value) => expect(sum(value, 1)).toBe(value + 1));
