# Test quality

Enable `test-quality` in the project preset list. Use `testRunner: bun` or `testRunner: vitest`. The preset has no managed files or dependency pins.

AQG checks JS and TS test and spec files and helpers under test directories. Include those paths in the verification scope. The static check never runs tests.

| Rule                                  | Reports                                                                                                       |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `test-quality/no-unit-io`             | Direct process, network, container and filesystem write calls in unit tests and helpers                       |
| `test-quality/no-test-install`        | Recognizable package installations outside release checks                                                     |
| `test-quality/require-expect-matcher` | Discarded `expect(...)` calls and incomplete chains such as `expect(value).not.toBeNull`                      |
| `test-quality/no-trivial-assertion`   | Self-comparisons, constant comparisons, simple JSON round trips and literal-only builtin or dependency checks |
| `test-quality/no-duplicate-case`      | Identical inline unit test bodies in the same block with literal titles and no callback parameters            |

For Bun and Vitest, call a matcher to check the result. For example, use `expect(result).toEqual(expected)`. A second argument to `expect` does not compare the values. The rule allows saved expectations, helper return values and static methods such as `expect.assertions(1)`.

Fallow also reports `fallow/low-signal-test` warnings for shallow assertions (`smoke`), mock call mirrors (`mock-call-mirror`), real timer waits (`real-timer-wait`), elapsed time assertions (`wall-clock-perf`) and repeated table rows (`duplicate-table-case`). Review the reported evidence before changing a test. For example, an elapsed time assertion can protect a timeout contract. These warnings do not fail verification.

Use a directory named `integration` or `e2e`, a `.pw.ts` file, or a filename such as `orders.integration.test.ts`, when the contract requires real I/O. Database setup scripts such as `tests/setup/testDatabase.bootstrap.ts` also use the integration limits. Use a `release` directory or a release filename for package installation tests. A repeat can verify isolation across integration tests. Duplicate detection therefore applies only to unit tests.

The rules resolve direct imports and aliases. The dependency check applies only to a single direct assertion on a package resolved under `node_modules`. The inputs and expected value must be literals. Wrappers, dynamic commands and indirect dependencies can hide operations. AQG also checks production copies through Fallow. Use `aqg test-quality run` to measure a suite and `aqg test-quality mutations` to review overlapping tests. See [the CLI guide](../../docs/cli.md#test-quality).
