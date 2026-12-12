import * as v from 'valibot';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  embeddedPresetModules,
  type PresetModuleKind,
} from '#system/distribution/embedded-presets.js';
import type { ActivatedPreset } from '../preset-contract.types.js';

const ModuleSchema = v.object({});

function modulePath(root: string, kind: PresetModuleKind): string | undefined {
  for (const extension of ['.js', '.ts']) {
    const path = join(root, kind + extension);
    if (existsSync(path)) return path;
  }
  return undefined;
}

export function presetModuleLoader<T extends object>(
  kind: PresetModuleKind,
  isModule: (value: object) => value is T,
  requiredExports: string,
) {
  return async (preset: ActivatedPreset): Promise<T | undefined> => {
    const modules = embeddedPresetModules.get(preset.name);
    let path: string | undefined;
    let loaded: unknown;
    if (modules !== undefined) {
      const load = modules[kind];
      if (load === undefined) return undefined;
      path = preset.name + '/' + kind + '.js';
      loaded = await load();
    } else {
      path = modulePath(preset.root, kind);
      if (path === undefined) return undefined;
      loaded = await import(pathToFileURL(path).href);
    }
    if (!v.is(ModuleSchema, loaded) || !isModule(loaded)) {
      throw new Error('preset ' + kind + ' module ' + path + ' must export ' + requiredExports);
    }
    return loaded;
  };
}
