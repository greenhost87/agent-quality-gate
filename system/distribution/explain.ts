import { SHIPPED_PRESET_NAMES, resolvePresetReference } from '../presets/preset-catalog.js';
import { readOxlintConfig } from '../config/verify-config-files/verify-config-files.js';
import { packagedAssetsDirectory } from '../config/packaged-assets/packaged-assets.js';
import { output } from './verify-cli.js';

const guidance = new Map([
  [
    'aqg/no-production-test-substitution',
    'Mocking project code can hide defects. Replace jest.mock("../payment-service") with the real service. Mock the external provider.',
  ],
  [
    'no-debugger',
    'A debugger statement can pause execution. Remove debugger and use a breakpoint in your editor.',
  ],
  [
    'test-production-copy',
    'A copied implementation can reproduce the same defect. Import the production function and assert an independently calculated result.',
  ],
  ['nextjs/no-img-element', 'Use next/image instead of a raw <img> to enable image optimization.'],
]);
export async function explain(rule: string, json: boolean) {
  const owners: string[] = [];
  if (
    Object.hasOwn(readOxlintConfig(packagedAssetsDirectory()).rules ?? {}, rule) ||
    rule === 'no-debugger'
  )
    owners.push('Oxlint');
  if (rule === 'test-production-copy') owners.push('Fallow');
  for (const name of SHIPPED_PRESET_NAMES) {
    // A provider declares the rule itself. Its dependencies may require a particular baseline.
    const { manifest } = await resolvePresetReference(name);
    if (
      Object.hasOwn(manifest.oxlint.rules, rule) ||
      Object.hasOwn(manifest.fallow?.rules ?? {}, rule) ||
      manifest.oxlint.overrides.some((item) => Object.hasOwn(item.rules, rule))
    )
      owners.push(name);
  }
  const advice = guidance.get(rule);
  if (!owners.length && !advice) {
    output(json, 2, 'Unknown rule ' + rule);
    return;
  }
  output(
    json,
    0,
    [
      rule,
      'Provided by ' + owners.join(', '),
      advice ?? 'Run aqg audit --json to see diagnostic messages and available help for this rule.',
    ].join('\n'),
    { rule, owners, advice },
  );
}
