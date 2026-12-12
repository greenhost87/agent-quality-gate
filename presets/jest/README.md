# Preset: `jest`

Select Jest with `testRunner: jest` in your AQG project configuration. The Jest preset applies to JavaScript and TypeScript `*.test.*`, `*.spec.*`, and `__tests__/**` files. It enables Jest globals there, not in application code. It does not install or run Jest.

`aqg-jest/no-production-test-substitution` replaces the Bun-oriented `aqg/no-production-test-substitution` when Jest is selected. It rejects:

- `jest.mock`, `jest.doMock`, `jest.setMock`, and `jest.unstable_mockModule` when the target is a project module or cannot be proven to be an external package or Node builtin.
- `jest.spyOn` and `jest.replaceProperty` on imported project implementations.
- Direct mutation of imported project implementations.

The rule recognizes the global `jest` and the Jest object from `@jest/globals`, including aliases. It traces ES imports and static CommonJS loads (including `jest.requireActual`). It does not resolve Jest-specific aliases or infer dynamic module names. Calls to unrelated runner APIs are not treated as Jest. Local stubs such as `jest.fn()` remain allowed, as do substitutions at Node builtin and resolved external-package boundaries.

Requires: none. Managed files: none. Dependencies: none.
