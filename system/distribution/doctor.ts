import { containsPrivatePath } from '../gate/quality-gate-run/private-errors.js';
import { canRunAnalyzer } from '../native-tools/analyzers.js';
import { inventoryExecutable } from '../native-tools/ui-inventory.js';
import { TOML } from 'bun';
import * as v from 'valibot';
import {
  isExecFormAqgStopHook,
  type ConfigDocument,
} from '../scripts/install-local/wire-harnesses.js';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import packageJson from '#package' with { type: 'json' };
import { findProjectForCwd, type GlobalProject } from '../config/global-config/global-config.js';
import { scopeError, selectedPackages } from '../config/linked-checkout/linked-checkout.js';
import { validatePresetOptions } from '../presets/load-preset-gate-config.js';
import { resolvePresetContract } from '../presets/preset-catalog.js';
import { fallowExecutablePath, lintToolPath } from '../gate/run/verify-tool-run.js';
import { runNodeProcess } from '../process/run-node-tool/run-node-tool.js';
import { verificationConfig, output } from './verify-cli.js';
import { latestRun, report } from './report.js';

const jsonDocument = v.pipe(v.string(), v.parseJson(), v.looseObject({}));
const hooksSchema = v.object({
  hooks: v.object({
    stop: v.optional(v.array(v.looseObject({})), []),
    Stop: v.optional(v.array(v.object({ hooks: v.array(v.looseObject({})) })), []),
  }),
});
function checkFile(path: string, check: (doc: ConfigDocument) => boolean) {
  const file = join(homedir(), path);
  if (!existsSync(file)) return '—';
  try {
    const text = readFileSync(file, 'utf8');
    const doc = path.endsWith('.toml')
      ? v.parse(v.looseObject({}), TOML.parse(text))
      : v.parse(jsonDocument, text);
    return check(doc) ? 'found' : '—';
  } catch {
    return 'invalid';
  }
}
function hasServer(doc: ConfigDocument) {
  const servers = v.safeParse(v.looseObject({}), doc.mcp_servers ?? doc.mcpServers);
  if (!servers.success) return false;
  return v.is(v.object({ command: v.string() }), servers.output['agent-quality-gate']);
}
function hasHook(doc: ConfigDocument) {
  const result = v.safeParse(hooksSchema, doc);
  if (!result.success) return false;
  const hooks = result.output.hooks;
  return [...hooks.stop, ...hooks.Stop.flatMap((group) => group.hooks)].some(isExecFormAqgStopHook);
}
function wiring() {
  const clients = [
    ['Codex', '.codex/config.toml', '.codex/hooks.json'],
    ['Claude', '.claude.json', '.claude/settings.json'],
    ['Cursor', '.cursor/mcp.json', '.cursor/hooks.json'],
  ] as const;
  return clients
    .map(
      ([name, mcp, hook]) =>
        name + ' MCP ' + checkFile(mcp, hasServer) + ' · Stop ' + checkFile(hook, hasHook),
    )
    .concat(
      'Pi extension ' +
        checkFile('.pi/agent/settings.json', (doc) =>
          JSON.stringify([doc.packages, doc.extensions]).includes('agent-quality-gate'),
        ),
    );
}
async function inspectionTarget(json: boolean) {
  const config = await verificationConfig(undefined, json, true);
  if (!config) return undefined;
  const configured = findProjectForCwd(process.cwd(), config.projects);
  if (!configured) {
    output(json, 4, 'Project not configured. Run aqg init.');
    return undefined;
  }
  const { packages } = selectedPackages(process.cwd(), configured, config.projects);
  const target = packages[0];
  if (!target || packages.length !== 1) {
    output(json, 2, 'Run this command inside one configured scope.');
    return undefined;
  }
  const error = scopeError(target);
  if (error) {
    output(json, 2, error);
    return undefined;
  }
  return target;
}

export async function inspectionPlan(project: GlobalProject) {
  const references =
    project.testRunner === 'jest'
      ? [...project.presets, 'jest']
      : project.presets.filter((name) => name !== 'jest' || project.testRunner === undefined);
  const { names, activated } = await resolvePresetContract(references, project.baselinePreset);
  const tools = [
    { name: 'oxlint', path: lintToolPath('oxlint'), native: false },
    { name: 'tsrs', path: lintToolPath('tsrs'), native: true },
    { name: 'fallow', path: fallowExecutablePath(), native: true },
  ];
  if (project.uiInventory || names.includes('playwright-scenarios'))
    tools.push({ name: 'agent-ui-inventory', path: inventoryExecutable(), native: true });
  return {
    names,
    tools,
    configError: await validatePresetOptions(activated, project.presetConfig),
  };
}

export async function inspectProject(json: boolean, last?: string) {
  const target = await inspectionTarget(json);
  if (!target) return;
  const { project, root } = target;
  if (last !== undefined) {
    report(root, last, json);
    return;
  }
  const { names, tools, configError } = await inspectionPlan(project);
  if (configError) {
    output(json, 2, configError);
    return;
  }
  const checks = await Promise.all(
    tools.map(async (tool) => {
      if (tool.name === 'tsrs' && !canRunAnalyzer(tool.path + '-lint')) {
        return {
          name: tool.name,
          ok: false,
          version: 'Missing or non-executable tsrs-lint launcher',
        };
      }
      const result = await runNodeProcess({
        name: tool.name,
        args: [tool.path, '--version'],
        runtime: tool.native ? 'native' : undefined,
        timeoutMs: 5000,
        failurePrefix: 'Cannot start ',
      });
      return {
        name: tool.name,
        ok: result.exitCode === 0,
        version:
          result.exitCode === 0 && !containsPrivatePath(result.stdout)
            ? result.stdout.trim()
            : 'unavailable',
      };
    }),
  );
  const integrations = wiring();
  const latest = latestRun(root);
  const lines = [
    'AQG ' + packageJson.version,
    root,
    'Presets ' + names.join(', '),
    ...checks.map((tool) => tool.name + ' ' + (tool.ok ? tool.version : 'unavailable')),
    ...(checks.some((check) => !check.ok)
      ? ['Run `aqg install` to restore missing analyzers.']
      : []),
    'Configuration markers',
    ...integrations,
    'Last run ' +
      (latest
        ? new Date(latest.t * 1000).toISOString() +
          ' ' +
          (latest.r === 0 ? 'passed' : latest.r === 1 ? 'failed' : 'skipped')
        : '—'),
    ...project.warnings,
  ];
  output(json, checks.every((tool) => tool.ok) ? 0 : 3, lines.join('\n'), {
    root,
    presets: names,
    checks,
    integrations,
    latest,
  });
}
