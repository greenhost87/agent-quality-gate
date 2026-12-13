#!/usr/bin/env bun

import { createCli, reportCommandError, runCli } from '#system/process/command/command.js';
import { setEnv } from '#system/gate/read-env/read-env.js';
import { executeVerify } from '#system/gate/run/execute-verify.js';
import { formatVerifyOk } from '#system/gate/run/verify-ok-message.js';
import { verifyTestQuality } from './test-quality.js';
import { localVerifyRequest } from './cli.js';
import { verifyLocalPresetPackages } from './preset-baseline-verify.js';
import { rejectCrossPresetImports } from './preset-isolation.js';
import { verifyLocalPresetPacks } from './preset-pack-run.js';
import { firstNonZeroResult } from '#system/gate/public-verify/preset-verify-result.js';
import { withSourcePackageResolution } from '../source-package-resolution/source-package-resolution.js';
import {
  streamResultFromVerifyResult,
  writeVerifyStreams,
  type StreamResult,
} from '#system/gate/public-verify/verify-streams.js';

function timedOk(label: string, startedAt: number): StreamResult {
  return {
    exitCode: 0,
    stdout: formatVerifyOk(label, Math.round(performance.now() - startedAt)),
    stderr: '',
  };
}

try {
  await withSourcePackageResolution(async () => {
    await runCli(createCli('verify'), process.argv.slice(2), 'Usage: bun run verify', async () => {
      // Apply the same clone threshold to AQG tests and production code.
      setEnv('AQG_INCLUDE_SHORT_TEST_DUPLICATES', '1');
      const isolationStartedAt = performance.now();
      const isolation = rejectCrossPresetImports(process.cwd());
      if (isolation.exitCode !== 0) {
        writeVerifyStreams(isolation);
        process.exitCode = isolation.exitCode;
        return;
      }
      writeVerifyStreams(timedOk('preset isolation', isolationStartedAt));

      const [repositoryVerify, packages, packs, tests] = await Promise.all([
        executeVerify(localVerifyRequest()),
        verifyLocalPresetPackages(process.cwd()),
        verifyLocalPresetPacks(process.cwd()),
        verifyTestQuality(),
      ]);
      const repository = streamResultFromVerifyResult(repositoryVerify);
      writeVerifyStreams(repository);
      writeVerifyStreams(packages);
      writeVerifyStreams(packs);
      writeVerifyStreams(tests);
      process.exitCode = firstNonZeroResult(repository, packages, packs, tests)?.exitCode ?? 0;
    });
  });
} catch (error) {
  reportCommandError('verify', error instanceof Error ? error : String(error));
  process.exitCode = 2;
}
