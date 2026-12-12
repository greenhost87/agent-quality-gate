import * as v from 'valibot';
import { invalidProjectRelativeEntries } from '#system/config/entries/entries.js';
import type { ToolRunner } from '../execute-verify.js';
import {
  checkResultFromDiagnostics,
  failedCheckResult,
  type CheckResult,
  type Diagnostic,
} from '../check-result.js';
import { readInventory, type Interaction } from './inventory.js';
import { playwrightLinks } from './links.js';

function missing(row: Interaction): Diagnostic {
  return {
    source: 'ui-inventory',
    ruleId: 'aqg/missing-playwright-test',
    severity: 'error',
    location: { path: row.file, line: row.line, column: row.column },
    message: `Write a Playwright test for <${row.component}> ${row.interaction} (${row.attribute}). Add @aqg:${row.id} to its title.`,
    help: 'Use test from @playwright/test in a *.pw.ts or *.spec.ts file in the E2E directory. Choose the user and expected outcome. You can assert that the control is absent.',
  };
}

const settings = v.object({
  scenarioDirectory: v.optional(
    v.pipe(
      v.string(),
      v.check((path) => invalidProjectRelativeEntries([path]) === undefined),
    ),
    'tests/e2e',
  ),
  requiredScenarios: v.optional(v.array(v.string()), []),
});

export async function checkUiInventory(
  root: string,
  run: ToolRunner,
  config?: object,
): Promise<CheckResult> {
  try {
    const { interactions } = await readInventory(root, run);
    const { scenarioDirectory, requiredScenarios } = v.parse(settings, config ?? {});
    const { links, scenarios } = playwrightLinks(root, scenarioDirectory);
    const diagnostics = interactions.filter((row) => !links.has(row.id)).map(missing);
    for (const name of requiredScenarios) {
      if (!scenarios.has(name))
        diagnostics.push({
          source: 'ui-inventory',
          ruleId: 'missing-scenario',
          severity: 'error',
          message: `Required scenario ${name} is missing`,
        });
    }
    return { lintGroup: 'e2e', ...checkResultFromDiagnostics(diagnostics) };
  } catch (error) {
    return failedCheckResult(2, `UI inventory: ${String(error)}`, { stderr: String(error) });
  }
}
