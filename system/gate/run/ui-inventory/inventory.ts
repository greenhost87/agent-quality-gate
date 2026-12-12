import { resolve } from 'node:path';
import { inventoryExecutable } from '#system/native-tools/ui-inventory.js';
import * as v from 'valibot';
import { runNodeProcess } from '#system/process/run-node-tool/run-node-tool.js';
import type { ToolRunner } from '../execute-verify.js';

const coordinate = v.pipe(v.number(), v.integer(), v.minValue(1));
const interaction = v.object({
  id: v.pipe(v.string(), v.regex(/^[a-f0-9]{20}$/u)),
  file: v.string(),
  line: coordinate,
  column: coordinate,
  component: v.string(),
  interaction: v.string(),
  attribute: v.string(),
  text: v.nullable(v.string()),
});
const report = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({
    schemaVersion: v.literal(1),
    files: v.pipe(v.number(), v.integer(), v.minValue(0)),
    interactions: v.array(interaction),
  }),
);
export type Interaction = v.InferOutput<typeof interaction>;
export async function readInventory(
  directory: string,
  run: ToolRunner = runNodeProcess,
): Promise<v.InferOutput<typeof report>> {
  const result = await run({
    name: 'agent-ui-inventory',
    runtime: 'native',
    args: [inventoryExecutable(), resolve(directory)],
    failurePrefix: 'Run `aqg install` or check AQG_UI_INVENTORY_PATH. Cannot start ',
  });
  if (result.exitCode !== 0) throw new Error(result.stderr.trim() || 'agent-ui-inventory failed');
  return v.parse(report, result.stdout);
}
