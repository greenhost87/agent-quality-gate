import { join } from 'node:path';
import { describe, expect, it } from 'bun:test';
import { homeInstalledPresetRoot } from '#system/config/agent-quality-gate-home.ts';
import { readFixture } from '#system/tests/support/fixture-files.ts';
import { useIsolatedAgentQualityGateHome } from '#system/tests/support/isolated-home.ts';
import { projectConfig } from '#system/tests/support/config-fixtures.ts';
import { writePresetManifest } from '#system/tests/support/preset-fixtures.ts';
import {
  findProjectForCwd,
  normalizeGlobalQualityGateConfig,
  parseCliConfig,
  readGlobalQualityGateConfig,
} from '#system/config/global-config/global-config.ts';

const FIXTURES_ROOT = join(import.meta.dir, '../.quality-fixtures/global-config');
const root = '/projects/example';
useIsolatedAgentQualityGateHome();

function projectConfiguration(extra: object) {
  return normalizeGlobalQualityGateConfig(projectConfig(root, extra));
}

function projectPresetConfig(extra: object) {
  return projectConfiguration(extra).projects[0]?.presetConfig;
}

async function expectPresetConfigFromFixture(
  fixtureName: string,
  expected: Record<string, object>,
): Promise<void> {
  const configPath = join(FIXTURES_ROOT, fixtureName);
  const config = await readGlobalQualityGateConfig(configPath);
  expect(config.projects[0]?.presetConfig).toEqual(expected);
}

describe('global config presetConfig', () => {
  it('activates and configures presets from one map', async () => {
    await writePresetManifest(homeInstalledPresetRoot('custom-policy'), 'custom-policy');
    const config = projectConfiguration({
      ignorePatterns: ['migrations/**'],
      presets: {
        config: null,
        'custom-policy': { enabled: true },
        baseline: { maxInlineParameterObjectMembers: 3 },
      },
    });
    expect(config.projects[0]?.ignorePatterns).toEqual(['migrations/**']);
    expect(config.projects[0]?.presets).toEqual(['config', 'custom-policy', 'baseline']);
    expect(config.projects[0]?.presetConfig).toEqual({
      'custom-policy': { enabled: true },
      baseline: { maxInlineParameterObjectMembers: 3 },
    });
  });

  it('stores nested presetConfig bags without validating preset schemas', async () => {
    await expectPresetConfigFromFixture('valid-module-placement.yaml', {
      layout: {
        placement: {
          directories: ['system/agents'],
          rootExceptions: {
            'system/agents': ['agents.types.ts'],
          },
        },
      },
    });
  });

  it('allows a preset without a presetConfig section', () => {
    expect(projectConfiguration({ presets: ['config'] }).projects[0]).toMatchObject({
      presets: ['config'],
      presetConfig: {},
    });
  });

  it('rejects separate presetConfig options in version 3', async () => {
    const configPath = join(FIXTURES_ROOT, 'missing-preset.yaml');
    const config = await readGlobalQualityGateConfig(configPath);
    expect(config.projects).toEqual([]);
    const text = await readFixture(FIXTURES_ROOT, 'missing-preset.yaml');
    expect(() => parseCliConfig(text)).toThrow('Unsupported presetConfig in /tmp/example');
  });

  it('stores invalid-looking presetConfig sections as raw objects', async () => {
    await expectPresetConfigFromFixture('invalid-root-exception.yaml', {
      layout: {
        placement: {
          directories: ['system/agents'],
          rootExceptions: {
            'system/database': ['connection.ts'],
          },
        },
      },
    });
  });

  it('stores baseline options under presetConfig.baseline', () => {
    expect(
      projectPresetConfig({
        presets: {
          baseline: {
            maxInlineParameterObjectMembers: 3,
            noClassSuffixes: ['Error', 'Element'],
          },
        },
      }),
    ).toEqual({
      baseline: {
        maxInlineParameterObjectMembers: 3,
        noClassSuffixes: ['Error', 'Element'],
      },
    });
  });

  it('drops non-object presetConfig section values', () => {
    expect(
      projectPresetConfig({
        presets: {
          baseline: { maxInlineParameterObjectMembers: 3 },
          broken: true,
        },
      }),
    ).toEqual({
      baseline: { maxInlineParameterObjectMembers: 3 },
    });
  });

  it('ignores flat keys outside presets', () => {
    expect(
      projectPresetConfig({
        baseline: { maxInlineParameterObjectMembers: 3 },
        modulePlacement: { directories: ['system/agents'] },
      }),
    ).toEqual({});
  });
});

describe('global config package presets', () => {
  it('does not activate packages as a preset', () => {
    const config = projectConfiguration({
      presets: ['packages'],
    });
    expect(config.projects[0]?.presets).toEqual([]);
    expect(config.projects[0]?.presetConfig).toEqual({});
  });

  it('accepts home-installed preset names', async () => {
    await writePresetManifest(homeInstalledPresetRoot('demo-optional'), 'demo-optional');
    const config = projectConfiguration({
      presets: ['demo-optional', 'config'],
    });
    expect(config.projects[0]?.presets).toEqual(['demo-optional', 'config']);
  });

  it('drops unknown preset names instead of rejecting the project', () => {
    const config = projectConfiguration({
      presets: ['not-a-real-optional-preset', 'config'],
    });
    expect(config.projects[0]?.presets).toEqual(['config']);
  });

  it('drops absolute preset paths', () => {
    const packagesPreset = join(FIXTURES_ROOT, 'packages');
    const config = projectConfiguration({
      presets: [packagesPreset, 'config'],
    });
    expect(config.projects[0]?.presets).toEqual(['config']);
  });

  it('ignores obsolete top-level packages config', () => {
    const config = normalizeGlobalQualityGateConfig({
      projects: [
        {
          root,
          entries: ['src/index.ts', 'playwright.config.ts'],
          presets: ['layout', 'playwright'],
          packages: { allowedRootModules: ['config.ts'] },
        },
      ],
    });
    expect(config.warnings).toEqual([]);
  });

  const conflictCases: Array<{
    title: string;
    entries: string[];
    presets: string[];
    allowedRootModules: string[];
    expectedWarnings: string[];
  }> = [
    {
      title: 'reports both missing root modules for Playwright and Next.js',
      entries: ['src/index.ts', 'next.config.ts'],
      presets: ['layout', 'playwright'],
      allowedRootModules: ['config.ts'],
      expectedWarnings: [
        'verify: preset conflict: packages + playwright require playwright.config.ts in presets.layout.packages.allowedRootModules',
        'verify: preset conflict: packages requires next.config.ts in presets.layout.packages.allowedRootModules when next.config.ts is in entries',
      ],
    },
    {
      title: 'warns when packages lists next.config.ts in entries but not allowedRootModules',
      entries: ['src/index.ts', 'next.config.ts'],
      presets: ['layout'],
      allowedRootModules: ['config.ts'],
      expectedWarnings: [
        'verify: preset conflict: packages requires next.config.ts in presets.layout.packages.allowedRootModules when next.config.ts is in entries',
      ],
    },
    {
      title: 'stays quiet when packages + playwright allowlist includes companion root configs',
      entries: ['src/index.ts', 'next.config.ts', 'playwright.config.ts'],
      presets: ['layout', 'playwright'],
      allowedRootModules: ['config.ts', 'next.config.ts', 'playwright.config.ts'],
      expectedWarnings: [],
    },
  ];
  for (const { title, entries, presets, allowedRootModules, expectedWarnings } of conflictCases) {
    it(title, () => {
      const config = projectConfiguration({
        entries,
        presets: {
          layout: { packages: { allowedRootModules } },
          ...(presets.includes('playwright') ? { playwright: {} } : {}),
        },
      });
      expect(config.warnings).toEqual(expectedWarnings);
      expect(config.projects[0]?.warnings).toEqual(config.warnings);
    });
  }
});

describe('global verify logging config', () => {
  it('preserves an explicit agent run log setting', () => {
    const config = normalizeGlobalQualityGateConfig({
      projects: [],
      verify: { agentRunLogs: false },
    });
    expect(config.verify).toEqual({ agentRunLogs: false });
  });

  it('ignores a malformed agent run log setting', () => {
    const config = normalizeGlobalQualityGateConfig({
      projects: [],
      verify: { agentRunLogs: 'off' },
    });
    expect(config.verify).toBeUndefined();
  });
});

describe('global project configuration', () => {
  it('skips malformed preset config fields', () => {
    for (const malformed of [{ presets: 'not-an-array' }, { presetConfig: 'not-an-object' }]) {
      const config = normalizeGlobalQualityGateConfig({
        projects: [{ root, entries: ['src/index.ts'], ...malformed }],
      });
      expect(config.projects).toEqual([]);
    }
  });
});

it('returns no projects for invalid YAML', async () => {
  const config = await readGlobalQualityGateConfig(join(FIXTURES_ROOT, 'invalid-yaml.txt'));
  expect(config).toEqual({ projects: [], warnings: [] });
});

it('returns no projects when projects is not an array', () => {
  expect(normalizeGlobalQualityGateConfig({ projects: true })).toEqual({
    projects: [],
    warnings: [],
  });
});

it('rejects a relative project root in CLI configuration', () => {
  expect(() => parseCliConfig('projects: [{root: relative, entries: [src/index.ts]}]')).toThrow(
    'Invalid or duplicate project',
  );
});

it('a configured project does not cover its immediate parent', () => {
  const config = projectConfiguration({});
  expect(findProjectForCwd(root, config.projects)?.root).toBe(root);
  expect(findProjectForCwd('/projects', config.projects)).toBeUndefined();
});

it('requires current layout names and points to their replacement', () => {
  for (const [name, section] of [
    ['module-placement', 'placement'],
    ['packages', 'packages'],
  ] as const) {
    const text = JSON.stringify(projectConfig(root, { presets: { [name]: {} } }));
    expect(() => parseCliConfig(text)).toThrow('Use presets.layout.' + section);
  }
});

it('reports the project and the unknown preset in CLI errors', () => {
  const input = { projects: [{ root, entries: ['src/index.ts'], presets: ['unknown-example'] }] };
  expect(() => parseCliConfig(JSON.stringify(input))).toThrow(
    'Unknown preset "unknown-example" in ' + root,
  );
});
