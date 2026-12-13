import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { agentQualityGateHome } from './agent-quality-gate-home.ts';

export function projectArtifactRunId(): string {
  return `${process.pid.toString(36)}-${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 10)}`;
}

function projectScopedArtifactPath(
  directory: string,
  fileName: string,
  projectRoot: string,
): string {
  const id = projectArtifactRunId();
  return join(resolve(projectRoot), '.aqg', directory, fileName.replaceAll('{id}', id));
}

export function fallowConfigPathForProject(projectRoot: string): string {
  return projectScopedArtifactPath('fallow', '{id}.json', projectRoot);
}

function fallowCachePath(projectRoot: string, fileName: string): string {
  return join(resolve(projectRoot), '.aqg', 'cache', 'fallow', fileName);
}

/** Persistent generated Fallow config reused across verify runs. */
export function verifyFallowConfigPathForProject(projectRoot: string): string {
  return fallowCachePath(projectRoot, 'verify.json');
}

export function verifyTestFallowConfigPathForProject(projectRoot: string): string {
  return fallowCachePath(projectRoot, 'verify-tests.json');
}

/** Persistent Fallow config for duplicate detection. */
export function verifyDupesFallowConfigPathForProject(projectRoot: string): string {
  return fallowCachePath(projectRoot, 'verify-dupes.json');
}

export function verifyNormalizedTestDupesFallowConfigPathForProject(projectRoot: string): string {
  return fallowCachePath(projectRoot, 'verify-test-dupes.json');
}

/**
 * Fallow extraction cache (`cache.dir`) for the first verify launch
 * (`check + health`, `--skip dupes`).
 */
export function fallowCombinedCacheDirForProject(projectRoot: string): string {
  return fallowCachePath(projectRoot, 'combined');
}

/** Fallow extraction cache for duplicate detection. */
export function fallowDupesCacheDirForProject(projectRoot: string): string {
  return fallowCachePath(projectRoot, 'dupes');
}

// Oxlint loads plugins by absolute path. Keep both configs outside the workspace.
export function oxlintConfigDirectory(projectRoot: string): string {
  const key = createHash('sha256').update(resolve(projectRoot)).digest('hex');
  return resolve(agentQualityGateHome(), 'cache', 'oxlint', key);
}

export function oxlintConfigPathForProject(projectRoot: string): string {
  return join(oxlintConfigDirectory(projectRoot), projectArtifactRunId() + '.config.ts');
}
