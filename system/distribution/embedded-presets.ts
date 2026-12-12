import type { PresetManifest } from '../presets/preset-contract.types.js';

// The standalone build replaces this module with the packaged manifests and lazy module imports.
export const embeddedPresets: ReadonlyMap<string, PresetManifest> = new Map();

type PresetModules = {
  check?: () => Promise<unknown>;
  'gate-config'?: () => Promise<unknown>;
};
export type PresetModuleKind = keyof PresetModules;
export const embeddedPresetModules: ReadonlyMap<string, PresetModules> = new Map();
