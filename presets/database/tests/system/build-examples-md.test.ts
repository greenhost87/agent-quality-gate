import { file } from 'bun';
import { join } from 'node:path';
import { expect, test } from 'bun:test';
import { renderDatabaseExamplesMarkdown } from 'agent-quality-gate/internal/presets/database/build-examples-md.ts';

test('database examples markdown embeds gated example sources', async () => {
  const markdown = await renderDatabaseExamplesMarkdown();

  expect(markdown).toContain('export async function listOrders');
  expect(markdown).toContain('useIsolatedTestDatabase');
  expect(markdown).toContain('syncCachesToDatabaseGeneration');
  expect(markdown).toBe(
    await file(join(import.meta.dir, '../../payload/database-examples.md')).text(),
  );
});
