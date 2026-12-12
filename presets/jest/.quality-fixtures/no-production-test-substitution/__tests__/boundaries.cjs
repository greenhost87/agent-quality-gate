const fs = require('node:fs');
const path = require('node:path');
const { createOrder } = require('../src/pricing.cjs');
const { jest: runner } = require('@jest/globals');

jest.mock('node:fs');
runner.doMock('valibot', () => ({}));
jest.spyOn(fs, 'existsSync').mockReturnValue(false);
runner.replaceProperty(path, 'sep', '_');
runner.replaceProperty(createOrder(), 'status', 'cancelled');

const send = jest.fn(() => 'sent');
const port = { send: runner.fn() };
jest.spyOn(port, 'send');
jest.spyOn(send, 'mockName');
jest.mocked(port.send);
jest.createMockFromModule('../src/pricing.cjs');

function shadowed(jest, require) {
  jest.mock('../src/pricing.cjs');
  const service = require('../src/pricing.cjs');
  runner.spyOn(service, 'calculate');
}
