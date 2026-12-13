import { testLayout } from 'agent-quality-gate/internal/presets/layout/tests/layout-fixtures.ts';
import { piForemanOptions, agentTaskRunnerOptions, runRule } from './run-rule.ts';

const placementMessage =
  'Production modules under system/agents must use 1 to 1 concern directory segments.';
const redundantPrefixMessage =
  'Module "workflows-list.tsx" repeats the "workflows/" path context; use a basename without that prefix. Exact mirrored concern/module names remain valid.';
const editorPrefixMessage =
  'Module "editor-canvas-chrome.tsx" repeats the "edit/" path context; use a basename without that prefix. Exact mirrored concern/module names remain valid.';
testLayout(runRule, [
  {
    title: 'module placement is a no-op without configured directories',
    files: [['module-placement/invalid/flat', 'system/agents/worker-runtime.ts']],
  },
  {
    title: 'module placement rejects flat files under a watched directory',
    files: [['module-placement/invalid/flat', 'system/agents/worker-runtime.ts']],
    options: piForemanOptions,
    messages: [placementMessage],
  },
  {
    title: 'module placement rejects nested paths deeper than one concern segment',
    files: [['module-placement/invalid/too-deep', 'system/agents/cursor/history/normalize.ts']],
    options: piForemanOptions,
    messages: [placementMessage],
  },
  {
    title: 'module placement allows concern directories',
    files: [['module-placement/valid/nested', 'system/agents/workers/worker-runtime.ts']],
    options: piForemanOptions,
  },
  {
    title: 'module placement allows configured root exceptions',
    files: [['module-placement/valid/root-exception', 'system/agents/agents.types.ts']],
    options: piForemanOptions,
  },
  {
    title: 'module placement allows colocated tests under concern/tests',
    files: [
      [
        'module-placement/valid/colocated-tests',
        'system/agents/workers/tests/worker-runtime.test.ts',
      ],
    ],
    options: piForemanOptions,
  },
  {
    title: 'module placement allows the top-level tests tree at any depth',
    files: [['module-placement/valid/deep-tests', 'system/agents/tests/history/normalize.test.ts']],
    options: piForemanOptions,
  },
  {
    title: 'module placement ignores paths outside watched directories',
    files: [['module-placement/valid/unwatched', 'system/task-execution/executor.ts']],
    options: piForemanOptions,
  },
  {
    title: 'module placement rejects redundant concern prefixes in route modules',
    files: [['module-placement/invalid/redundant-prefix', 'app/app/workflows/workflows-list.tsx']],
    options: agentTaskRunnerOptions,
    messages: [redundantPrefixMessage],
  },
  {
    title: 'module placement allows short route module names',
    files: [['module-placement/valid/route-names', 'app/app/workflows/list.tsx']],
    options: agentTaskRunnerOptions,
  },
  {
    title: 'module placement allows mirrored route modules two concerns deep',
    files: [['module-placement/valid/route-names', 'app/app/workflow/list/list.tsx']],
    options: agentTaskRunnerOptions,
  },
  {
    title: 'module placement allows mixed flat and nested feature modules at maxDepth 2',
    files: [
      [
        'module-placement/valid/mixed-features',
        'app/components/features/fabrics/decimal-field.tsx',
      ],
      ['module-placement/valid/mixed-features', 'app/components/features/fabrics/card/card.tsx'],
      ['module-placement/valid/mixed-features', 'app/components/features/fabrics/card/details.tsx'],
    ],
    options: {
      directories: ['app/components/features'],
      maxDepth: { 'app/components/features': 2 },
    },
  },
  {
    title: 'module placement rejects prefixes copied from any ancestor concern',
    files: [
      [
        'module-placement/invalid/editor-prefix',
        'app/components/ui/workflow/edit/editor-canvas-chrome.tsx',
      ],
    ],
    options: agentTaskRunnerOptions,
    messages: [editorPrefixMessage],
  },
  {
    title: 'module placement rejects UI modules deeper than the configured maximum',
    files: [
      [
        'module-placement/invalid/editor-prefix',
        'app/components/ui/workflow/edit/editor-canvas-chrome/editor-canvas-chrome.tsx',
      ],
    ],
    options: agentTaskRunnerOptions,
    messages: [
      'Production modules under app/components/ui must use 1 to 2 concern directory segments.',
      editorPrefixMessage,
    ],
  },
  {
    title: 'module placement allows mirrored component concern names without prefixes',
    files: [
      [
        'module-placement/valid/component-concern',
        'app/components/ui/workflow/canvas-chrome/canvas-chrome.tsx',
      ],
    ],
    options: agentTaskRunnerOptions,
  },
  {
    title: 'module placement allows Phoenix-style button/button modules',
    files: [['module-placement/valid/component-concern', 'app/components/ui/button/button.tsx']],
    options: { directories: ['app/components/ui'], forbidConcernPrefix: ['app/components/ui'] },
  },
]);
