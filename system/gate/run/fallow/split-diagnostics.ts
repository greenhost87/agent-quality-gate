import type { CheckResult } from '../check-result.js';
import type { ToolRunResult } from '../execute-verify.js';
import {
  checkResultFromCombinedOutput,
  checkResultFromOwnSectionDiagnostics,
  combinedOutputFromToolRun,
} from './json-diagnostics.js';
import { type CombinedDupesSection } from './json-schemas.js';
import { codeDuplicationDiagnostics, withDuplicationHint } from './hygiene-list-diagnostics.js';

/**
 * `dupes` section of the dedicated third verify launch (`fallow --only dupes`).
 * `undefined` when the run produced no usable section.
 */
export function combinedDupesSectionFromToolRun(
  raw: ToolRunResult,
): CombinedDupesSection | undefined {
  return combinedOutputFromToolRun(raw)?.dupes;
}

/**
 * Dupes half of the split hygiene stage: the dedicated third verify launch
 * (`fallow --only dupes`) backs code-duplication diagnostics in-process.
 * Exit derivation matches the former combined fan-out (1 iff its own
 * findings are non-empty); crashes and schema failures still fail the phase.
 */
export function checkResultFromFallowDupesToolRun(
  raw: ToolRunResult,
  directories: readonly string[] = [],
): CheckResult {
  return checkResultFromCombinedOutput(raw, (combined) =>
    withDuplicationHint(
      checkResultFromOwnSectionDiagnostics(codeDuplicationDiagnostics(combined, directories)),
    ),
  );
}
