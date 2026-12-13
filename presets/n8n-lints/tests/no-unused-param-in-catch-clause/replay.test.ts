import {
  itReports,
  itReplays,
  itRegistersTypedVisitors,
} from 'agent-quality-gate/internal/presets/_shared/tests/rule-replay.ts';
import { describe } from 'bun:test';

import { HOT } from 'agent-quality-gate/testing/oxlint';

import { noUnusedParamInCatchClauseBench } from './bench.ts';

describe('no-unused-param-in-catch-clause visitors', () => {
  itRegistersTypedVisitors(noUnusedParamInCatchClauseBench, ['CatchClause']);
});

describe('no-unused-param-in-catch-clause reports', () => {
  itReports(
    'reports once per unused param on hot-unused',
    noUnusedParamInCatchClauseBench,
    'unusedParam',
    HOT,
  );

  itReplays(
    'reports underscore params even when referenced',
    noUnusedParamInCatchClauseBench,
    [
      {
        name: 'underscore',
        filename: '/bench/underscore.ts',
        code: 'try { run(); } catch (_error) { console.error(_error); }',
      },
    ],
    [['omitUnderscoreParam']],
  );

  const allowed = {
    used: 'try { run(); } catch (error) { console.error(error); }',
    bare: 'try { run(); } catch { report("failed"); }',
    rethrow: 'try { run(); } catch (error) { throw error; }',
  };
  itReplays(
    'allows used params, bare catch, and rethrow use',
    noUnusedParamInCatchClauseBench,
    Object.entries(allowed).map(([name, code]) => ({
      name,
      filename: '/bench/' + name + '.ts',
      code,
    })),
  );
});
