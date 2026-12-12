import { describe, expect, it } from 'bun:test';
import { normalizeGlobalQualityGateConfig } from '#system/config/global-config/global-config.ts';

describe('global project defaults', () => {
  it('inherits shared fields and recursively applies project overrides', () => {
    const firstProject = '/projects/firstProject';
    const secondProject = '/projects/secondProject';
    const config = normalizeGlobalQualityGateConfig({
      projectDefaults: {
        root: '/ignored/default/root',
        entries: ['src/index.ts'],
        ignorePatterns: ['generated/**'],
        autoFix: { oxlint: true, fallow: true },
        presets: {
          config: {},
          baseline: {
            maxInlineParameterObjectMembers: 3,
            noClassSuffixes: ['Error'],
          },
        },
      },
      projects: [
        {
          root: firstProject,
          entries: ['src/main.ts'],
          ignorePatterns: ['vendor/**'],
          autoFix: { fallow: false },
          presets: {
            baseline: { maxInlineParameterObjectMembers: 5 },
            playwright: {},
          },
        },
        { root: secondProject },
      ],
    });

    expect(config.projects).toHaveLength(2);
    expect(config.projects[0]).toMatchObject({
      entries: ['src/main.ts'],
      ignorePatterns: ['vendor/**'],
      autoFix: { oxlint: true, fallow: false },
      presets: ['config', 'baseline', 'playwright'],
      presetConfig: {
        config: {},
        baseline: {
          maxInlineParameterObjectMembers: 5,
          noClassSuffixes: ['Error'],
        },
        playwright: {},
      },
    });
    expect(config.projects[1]).toMatchObject({
      entries: ['src/index.ts'],
      ignorePatterns: ['generated/**'],
      autoFix: { oxlint: true, fallow: true },
    });
  });

  it('rejects malformed autoFix settings instead of silently enabling fixes', () => {
    const root = '/projects/root';
    const config = normalizeGlobalQualityGateConfig({
      projects: [
        { root, entries: ['src/index.ts'], autoFix: { oxlint: true } },
        { root: '/invalid/fix-type', entries: ['src/index.ts'], autoFix: { fallow: 'yes' } },
        { root: '/invalid/fix-key', entries: ['src/index.ts'], autoFix: { everything: true } },
      ],
    });
    expect(config.projects).toHaveLength(1);
    expect(config.projects[0]?.autoFix).toEqual({ oxlint: true });
  });

  it('ignores malformed project defaults', () => {
    const project = '/projects/project';
    const config = normalizeGlobalQualityGateConfig({
      projectDefaults: true,
      projects: [{ root: project, entries: ['src/index.ts'] }],
    });
    expect(config.projects).toHaveLength(1);
  });

  it('does not use a default root for project identity', () => {
    const config = normalizeGlobalQualityGateConfig({
      projectDefaults: { root: '/default/root', entries: ['src/index.ts'] },
      projects: [{}],
    });
    expect(config.projects).toEqual([]);
  });
});
