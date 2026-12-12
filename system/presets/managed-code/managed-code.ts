import { loadOxcParser } from '#system/process/oxc-parser/oxc-parser.js';

import { contentHash } from '../parse-preset-manifest.js';

export function managedSyntaxHash(path: string, bytes: Uint8Array): string | undefined {
  if (!/\.[cm]?[jt]sx?$/iu.test(path)) return undefined;
  const parser = loadOxcParser();
  try {
    const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes).replaceAll('\r\n', '\n');
    const parsed = parser.parseSync(path, source, {
      preserveParens: false,
      showSemanticErrors: true,
    });
    if (parsed.errors.length) return undefined;
    // Keep types, comments (including lint directives) and raw tagged template text.
    const syntax = JSON.stringify(
      [parsed.program, parsed.comments],
      function (this: object, key, value): unknown {
        if (key === 'start' || key === 'end') return undefined;
        if (
          key === 'raw' &&
          'type' in this &&
          this.type === 'Literal' &&
          'value' in this &&
          typeof this.value === 'string'
        )
          return undefined;
        if (typeof value === 'bigint') return value.toString();
        return value;
      },
    );
    return contentHash(syntax);
  } catch {
    // Invalid UTF-8 or an unreadable syntax tree cannot establish a formatting-only change.
    return undefined;
  }
}
