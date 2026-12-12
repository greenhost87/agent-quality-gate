import { vi as jest } from 'vitest';
import { mock } from 'node:test';
import { pricing } from './src/pricing.mjs';

jest.mock('./src/pricing.mjs');
jest.spyOn(pricing, 'calculate');
mock.module('./src/pricing.mjs');
mock.method(pricing, 'calculate');
