import { describe, expect, it } from 'bun:test';

import { containerRuntimeUnavailableResult } from '#system/scripts/self-test/container-runtime.ts';

describe('container runtime probe', () => {
  it('reports one actionable integration failure when the runtime is down', () => {
    const result = containerRuntimeUnavailableResult();
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('docker ps');
    expect(result.stdout).toBe('');
  });
});
