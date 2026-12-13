import {
  itRegistersTypedVisitors,
  itReports,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-replay.ts';
import { describe } from 'bun:test';

import { HOT } from 'agent-quality-gate/testing/oxlint';

import { noThinForwardersBench } from './bench.ts';
describe('no-thin-forwarders visitors', () => {
  itRegistersTypedVisitors(noThinForwardersBench, ['Program', 'ObjectExpression']);
});

describe('no-thin-forwarders reports', () => {
  itReports(
    'reports once per thin forwarder on hot-functions',
    noThinForwardersBench,
    'thinForwarder',
    HOT,
  );

  itReports(
    'reports once per thin forwarder on hot-object-properties',
    noThinForwardersBench,
    'thinForwarder',
    HOT,
    1,
  );
});
