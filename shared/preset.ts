// Preset entry points must not load the verify pipeline or the Oxlint AST helpers.
export {
  applyConfiguredRule,
  type OxlintRuleSetting,
} from '../system/presets/write-oxlint-config.js';
export {
  checkResultFromDiagnostics,
  failedCheckResult,
  type CheckResult,
  type Diagnostic,
} from '../system/gate/run/check-result.js';
export type { CheckHint } from '../system/gate/run/check-hints.js';
export type {
  PresetCheckModule,
  PresetVerifyContext,
} from '../system/presets/preset-contract.types.js';
export { readProjectPackageJson } from '../system/presets/read-project-package-json.js';
export { runCapturedProcess } from '../system/process/run-command/run-command.js';
export { formatPrefixedViolations } from '../system/gate/run/format-prefixed-violations.js';
export {
  fallowCacheEnvironment,
  listFallowDiscoveredFiles,
} from '../system/gate/preflight/fallow-analysis.js';
export { fallowDupesCacheDirForProject } from '../system/config/project-artifacts.js';
