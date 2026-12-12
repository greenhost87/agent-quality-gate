import { alertMessage } from './alert.js';

test('formats an alert', () => {
  expect(alertMessage('Ada')).toBe('Hello Ada');
});
