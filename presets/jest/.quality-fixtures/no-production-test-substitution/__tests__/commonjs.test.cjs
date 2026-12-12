const pricing = require('../src/pricing.cjs');
const { jest: runner } = require('@jest/globals');
const { spyOn: spy } = jest;

jest.mock('../src/pricing.cjs');
jest.doMock('../src/pricing.cjs', () => ({}));
jest.setMock('../src/pricing.cjs', {});
jest.mock('@/pricing');
jest.mock(process.argv[2]);
spy(pricing, 'calculate').mockReturnValue(99);
jest.replaceProperty(pricing, 'rate', 99);
const actual = runner.requireActual('../src/pricing.cjs');
runner.spyOn(actual, 'calculate');
pricing.calculate = () => 99;
Object.assign(pricing, { rate: 99 });
pricing.rate++;
delete pricing.rate;
