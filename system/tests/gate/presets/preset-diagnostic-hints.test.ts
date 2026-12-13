import { join } from 'node:path';
import { describe, expect, it } from 'bun:test';

import { collectPresetDiagnosticHints } from '#system/presets/load-preset-gate-config.ts';
import type { Diagnostic } from '#system/gate/run/check-result.ts';

const root = join(import.meta.dir, '../../../../presets');
const activated = ['baseline', 'bun-parse', 'database', 'playwright'].map((name) => ({
  name,
  root: join(root, name),
}));

function diagnostic(ruleId: string): Diagnostic {
  return { source: 'oxlint', ruleId, severity: 'error', message: 'finding' };
}

describe('preset diagnostic hints', () => {
  it('emits only the active preset hints for selected rules, not message text', async () => {
    const selected = [
      diagnostic('database/dao-boundaries'),
      diagnostic('bun-parse/no-raw-json-parse'),
      diagnostic('aqg/no-thin-forwarders'),
      diagnostic('no-restricted-imports'),
      diagnostic('playwright/e2e-runner'),
    ];
    const hints = await collectPresetDiagnosticHints(activated, selected);
    expect(hints).toMatchObject([
      { kind: 'document', owner: 'baseline', id: 'avoid-micro-splits' },
      { kind: 'document', owner: 'baseline', id: 'avoid-deep-relative-imports' },
      { kind: 'document', owner: 'bun-parse', id: 'bun-parse-json' },
      { kind: 'document', owner: 'database', id: 'database-boundary' },
      { kind: 'document', owner: 'playwright', id: 'playwright-e2e' },
    ]);
    expect(await collectPresetDiagnosticHints(activated.slice(2, 3), selected)).toMatchObject([
      { kind: 'document', owner: 'database', id: 'database-boundary' },
    ]);
    expect(
      await collectPresetDiagnosticHints(activated, [
        { ...diagnostic('other-rule'), message: 'database/dao-boundaries' },
      ]),
    ).toEqual([]);
  });
});
