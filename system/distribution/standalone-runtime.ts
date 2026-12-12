import { realpathSync } from 'node:fs';
import { dirname } from 'node:path';

declare const AQG_STANDALONE: boolean;

let runtimeRoot: string | undefined;

export function initializeStandalonePackageRoot(root: string): void {
  runtimeRoot = root;
}

/** Native tools and dynamic modules use the extracted, executable-owned runtime tree. */
export function standalonePackageRoot(): string | undefined {
  return typeof AQG_STANDALONE !== 'undefined' && AQG_STANDALONE
    ? (runtimeRoot ?? dirname(realpathSync(process.execPath)))
    : undefined;
}

/** Child JavaScript tools must use the embedded Bun CLI rather than re-enter AQG. */
export function bunToolEnvironment(
  environment: Record<string, string> = {},
): Record<string, string> {
  return standalonePackageRoot() === undefined ? environment : { ...environment, BUN_BE_BUN: '1' };
}
