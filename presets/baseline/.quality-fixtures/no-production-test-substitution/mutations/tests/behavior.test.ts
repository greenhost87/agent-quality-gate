import { test } from 'bun:test';
import * as pricing from '../src/pricing.ts';

test('changes imported code without the mocking API', () => {
  const target = pricing;
  target.calculate = () => 99;
  Object.assign(pricing, { calculate: () => 12 });
  delete pricing.calculate;
  pricing.counter++;
});
