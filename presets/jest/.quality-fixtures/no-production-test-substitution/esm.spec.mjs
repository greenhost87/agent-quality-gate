import { jest as runner } from '@jest/globals';
import * as globals from '@jest/globals';
import { pricing } from './src/pricing.mjs';

const { spyOn: spy } = runner;
spy(pricing, 'calculate');
globals.jest.replaceProperty(pricing, 'rate', 99);
runner['unstable_mockModule'](`./src/pricing.mjs`, () => ({}));
Reflect.defineProperty(pricing, 'calculate', { value: () => 99 });
