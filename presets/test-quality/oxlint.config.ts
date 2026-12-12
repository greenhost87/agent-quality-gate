import manifest from './manifest.json' with { type: 'json' };

export default {
  categories: { correctness: 'off' },
  jsPlugins: manifest.oxlint.plugins.map((plugin) => ({
    ...plugin,
    specifier: './' + plugin.specifier,
  })),
  overrides: manifest.oxlint.overrides,
};
