# Preset: `playwright`

Playwright Test house style for browser e2e. Independent of `database`.

```yaml
presets:
  playwright:
    e2eDirectory: web/e2e
    configPath: web/playwright.config.ts
```

Set `e2eDirectory` to the project-relative E2E directory. Its default is empty, so directory-scoped runner and black-box checks are inactive until configured.

Name browser specs `*.pw.{js,jsx,ts,tsx}`. The runner rule checks conventional test filenames and calls to imported test functions, including aliases. Support modules such as `env.ts` and `fixtures.ts` do not need a special suffix.

The runner rule checks every source file in the directory. It rejects named `test`/`it`/`describe` imports from `bun:test`, direct `chromium`/`firefox`/`webkit.launch()` calls, `Bun.spawn`, child-process imports, and imports of the Bun isolated-database helper. The black-box rule rejects DAO and `system/database` imports. Use Playwright's `page` fixture to drive the application.

`processRunnerImports` optionally lists additional exact module specifiers rejected in the configured E2E directory. The config rule checks `use.baseURL` and `webServer` on a default-exported object or inline `defineConfig({ ... })` object; other configuration shapes are not inspected by that rule.

Install Playwright and maintain the configuration in your project. Keep `webServer.command` under project control.

Point `webServer.command` at a project-owned script outside `tests/` and the configured E2E directory. The generated `.aqg/hints/presets/playwright/playwright-e2e.md` gives general black-box, baseURL, webServer, and external-origin guidance.

## External network substitutions

`playwright/external-network-only` rejects interception of the application backend. By default no network substitution is allowed. Declare external provider origins in the trusted AQG configuration, not in the application repository:

```yaml
presets:
  playwright:
    externalMockOrigins:
      - https://payments.example.com
```

Use direct `page.route('https://payments.example.com/**', handler)` calls. Relative URLs, wildcard hosts, regular expressions, predicates, computed matchers, and detached interception methods are rejected. HAR routing requires an explicit external `url` option. WebSocket routing follows the same policy with explicit `ws://` or `wss://` origins. Shared helpers importing `@playwright/test` are checked too. Never list an application origin as an external provider.

## Enable

Set `configPath` to select a configuration file relative to the scope root. Use forward slashes and a `.ts`, `.mts`, `.cts`, `.js`, `.mjs`, or `.cjs` extension. The selected file must exist in the scope. AQG reports `playwright/config` if the file is absent or points outside the scope.

If you omit `configPath`, the preflight looks for `playwright.config.*` with these extensions at the scope root. This check runs when a dependency section lists `@playwright/test` or when the configured `e2eDirectory` exists.
