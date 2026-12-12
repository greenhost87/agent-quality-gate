import * as pricing from '../src/pricing.ts';

function replaceLater() {
  alias.calculate = () => 1;
  service.calculate = () => 2;
  fromArray.calculate = () => 3;
  Object.assign(fromObject, { calculate: () => 4 });
}

const alias = pricing;
const service = new pricing.Service();
const [fromArray] = pricing.services;
const { active: fromObject } = pricing.services;

function shadowed(alias) {
  alias.calculate = () => 5;
}

replaceLater();
shadowed({});
service.total = 0;
