import { describe, expect, it } from 'bun:test';
import { checkResultFromOxlintToolRun } from '#system/gate/run/verify-tool-run.ts';

import {
  diagnosticFromOxlintJson,
  oxlintCodeToConfigRuleId,
  parseOxlintJsonOutput,
} from '#system/gate/run/oxlint/json.ts';

describe('oxlint JSON adapter', () => {
  it('suggests how to handle files outside tsconfig', () => {
    const outside = diagnosticFromOxlintJson({
      severity: 'error',
      message: 'File is outside the project',
    });
    expect(outside?.message).toContain('ignorePatterns');
  });
  it('maps plugin(code) to config rule ids', () => {
    for (const [code, rule] of [
      ['eslint(no-debugger)', 'no-debugger'],
      ['aqg(no-class)', 'aqg/no-class'],
      ['database(dao-boundaries)', 'database/dao-boundaries'],
      ['typescript(TS2322)', 'typescript/TS2322'],
    ] as const)
      expect(oxlintCodeToConfigRuleId(code)).toBe(rule);
  });

  it('distinguishes a native Next.js rule from a JS rule with the same diagnostic code', () => {
    const raw = { code: 'next(no-img-element)', message: 'bad image', severity: 'error' } as const;
    const native = diagnosticFromOxlintJson({
      ...raw,
      url: 'https://oxc.rs/docs/guide/usage/linter/rules/nextjs/no-img-element.html',
    });
    const custom = diagnosticFromOxlintJson(raw);
    expect(native?.ruleId).toBe('nextjs/no-img-element');
    expect(custom?.ruleId).toBe('next/no-img-element');
    expect(
      diagnosticFromOxlintJson({ ...raw, url: 'https://example.test/nextjs/no-img-element.html' })
        ?.ruleId,
    ).toBe('next/no-img-element');
  });

  it('parses diagnostics and keeps multiple labels', () => {
    const parsed = parseOxlintJsonOutput(
      JSON.stringify({
        diagnostics: [
          {
            message: 'duplicate condition',
            code: 'eslint(no-dupe-else-if)',
            severity: 'error',
            filename: 'src/a.ts',
            labels: [
              { span: { line: 2, column: 1 }, label: 'this condition' },
              { span: { line: 4, column: 3 }, label: 'is covered by' },
            ],
            help: 'remove the branch',
            url: 'https://example.test',
          },
        ],
      }),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const raw = parsed.output.diagnostics[0];
    expect(raw).toBeDefined();
    if (raw === undefined) {
      return;
    }
    const diagnostic = diagnosticFromOxlintJson(raw);
    expect(diagnostic?.ruleId).toBe('no-dupe-else-if');
    expect(diagnostic?.location?.line).toBe(2);
    expect(diagnostic?.related).toHaveLength(1);
    expect(diagnostic?.related?.[0]?.label).toBe('is covered by');
  });

  it('treats invalid JSON as a parse failure, not an empty pass', () => {
    const stdout = '{"diagnostics":[{"message":"ошибка';
    const result = checkResultFromOxlintToolRun({ exitCode: 1, stdout, stderr: '' }, new Set());
    expect(result.failures?.[0]).toMatchObject({
      message: 'oxlint returned malformed JSON (exit 1, stdout 40 bytes)',
      stdout,
    });
    expect(result.diagnostics).toEqual([]);
  });
});
