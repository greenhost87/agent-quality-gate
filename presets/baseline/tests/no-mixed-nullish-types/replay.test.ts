import {
  itReports,
  itReplays,
  itRegistersTypedVisitors,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-replay.ts';
import { describe } from 'bun:test';

import { HOT } from 'agent-quality-gate/testing/oxlint';
import { typeFixture } from 'agent-quality-gate/internal/presets/baseline/tests/support/read-rule-fixture.ts';

import { noMixedNullishTypesBench } from './bench.ts';

describe('no-mixed-nullish-types visitors', () => {
  itRegistersTypedVisitors(noMixedNullishTypesBench, [
    'TSUnionType:exit',
    'TSParenthesizedType:exit',
    'TSTypeAnnotation:exit',
    'TSOptionalType:exit',
    'TSNamedTupleMember:exit',
  ]);
});

describe('no-mixed-nullish-types reports', () => {
  itReports(
    'reports once per mixed parameter on hot-params',
    noMixedNullishTypesBench,
    'mixedNullish',
    HOT,
  );

  itReplays('allows single absence forms', noMixedNullishTypesBench, [
    typeFixture(import.meta.dir, 'allowed'),
  ]);

  itReplays(
    'reports aliases and inline nested unions as well as parameters',
    noMixedNullishTypesBench,
    [typeFixture(import.meta.dir, 'shapes')],
    [['mixedNullish', 'mixedNullish', 'mixedNullish', 'mixedNullish']],
  );
});
