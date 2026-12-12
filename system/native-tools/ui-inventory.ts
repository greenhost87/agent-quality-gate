import { isAbsolute, join } from 'node:path';
import { agentQualityGateHome } from '../config/agent-quality-gate-home.js';
import { releasePlatform } from '../distribution/platform.js';
import { getOptionalEnv } from '../gate/read-env/read-env.js';
import { canRunAnalyzer, managedTools } from './analyzers.js';

export const INVENTORY_VERSION = '0.1.0';
// Pin the verified release assets here. Never trust a checksum from the download request.
export const INVENTORY_SHA256: Readonly<Record<string, string>> = {
  'darwin-arm64': 'a44ea4bb0357eb8bfc0fc54253c6dc64913440908cbcbb7dc617fc44c4b4a89a',
  'darwin-x64': 'fa4330e3583351373d1cdf44df225423061d0a38405861e85e3f354cc3239486',
  'linux-arm64': 'c848fb4f4f20f9c312d7e200d0e9c9de36b0df419571d8c9ed9bd73ce54afdd7',
  'linux-x64': '91525d93d65a72300ca83865d1b97b8675c8d5224cf8c3218d39b2519f387f98',
};

export function installedInventoryPath(home = agentQualityGateHome()): string {
  return join(
    home,
    'tools',
    'agent-ui-inventory',
    INVENTORY_VERSION,
    releasePlatform(),
    'agent-ui-inventory',
  );
}

export function inventoryExecutable(): string {
  const override = getOptionalEnv('AQG_UI_INVENTORY_PATH');
  if (override !== undefined) {
    if (!isAbsolute(override)) throw new Error('AQG_UI_INVENTORY_PATH must be absolute');
    return override;
  }
  const installed = installedInventoryPath();
  return managedTools || canRunAnalyzer(installed) ? installed : 'agent-ui-inventory';
}
