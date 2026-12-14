import { $ } from 'bun';

await $`bun test --parallel --timeout 120000 tests/*.integration.test.ts tests/system/test-database-bootstrap-lazy.test.ts`;

// Each driver gets its own module graph and reuses the same PostgreSQL template.
const fixture = './.quality-fixtures/driver-runtime';
for (const driver of ['pg', 'postgres']) {
  await $`bun test --tsconfig-override=${fixture}/tsconfig.${driver}.json ${fixture}/runtime.test.ts`;
}
