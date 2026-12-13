import { expect, test } from 'bun:test';

test('lookup', () => expect(lookup('admin')).toBeDefined());
