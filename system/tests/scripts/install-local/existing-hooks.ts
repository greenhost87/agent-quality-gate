export function existingHooks(harness: string) {
  return hooksWithStop({
    type: 'command',
    command: 'bun /existing/agent-quality-gate/' + harness + '/stop-hook.ts',
    timeout: 60,
  });
}
export function hooksWithStop(stop: object) {
  return {
    PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo pre' }] }],
    Stop: [
      { hooks: [{ type: 'command', command: './hooks/wezterm-notify.sh' }] },
      { hooks: [stop] },
    ],
  };
}
