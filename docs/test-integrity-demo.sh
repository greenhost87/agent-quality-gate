#!/usr/bin/env bash
# Run with Bash and Bun. Pass the absolute path to the AQG executable.
set -euo pipefail
aqg=${1:-aqg}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export AGENT_QUALITY_GATE_HOME="$work/home"
mkdir -p "$work/app/src" "$work/app/tests"
"$aqg" extract "$AGENT_QUALITY_GATE_HOME/install"
cd "$work/app"
echo 'export function total(price: number) { return price * 2; }' > src/index.ts
"$aqg" init --yes
cat > tests/total.test.js <<'TEST'
import { expect, mock, test } from 'bun:test';
import { total } from '../src/index';
mock.module('../src/index', () => ({ total: () => 10 }));
test('one item costs its unit price', () => {
  expect(total(10)).toBe(10);
});
TEST
bun test
code=0
"$aqg" audit > "$work/findings" || code=$?
cat "$work/findings"
test "$code" = 1
grep -q 'no-production-test-substitution' "$work/findings"
cat > tests/total.test.js <<'TEST'
import { expect, test } from 'bun:test';
import { total } from '../src/index';
test('one item costs its unit price', () => {
  expect(total(10)).toBe(10);
});
TEST
if bun test; then exit 1; fi
echo 'export function total(price: number) { return price; }' > src/index.ts
bun test
"$aqg" verify
