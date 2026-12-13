import { greeting } from './greeting.js';

test('formats a greeting', () => {
  expect(greeting('Ada')).toBe('Hello Ada');
});
