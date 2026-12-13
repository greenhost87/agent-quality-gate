const TEST_PATH =
  /(?:^|\/)(?:test|tests|spec|specs|__tests__|e2e)(?:\/|$)|\.(?:test|spec|pw)\.[cm]?[jt]sx?$/u;

/** Whether a Fallow-reported file path is a test source (mirrors test-copy scope). */
export function isTestFilePath(path: string, directories: readonly string[] = []): boolean {
  const normalized = path.replaceAll('\\', '/').replace(/^\.\//u, '');
  return TEST_PATH.test(normalized) || directories.some((dir) => normalized.startsWith(dir + '/'));
}

export function testFileGlobs(directories: readonly string[], prefix = '') {
  const extensions = '.{js,jsx,ts,tsx,cjs,mjs,cts,mts}';
  const additional = directories.map((dir) => prefix + dir + '/**/*' + extensions);
  return {
    additional,
    files: [
      prefix + '**/*.{test,spec,pw}' + extensions,
      prefix + '**/{test,tests,spec,specs,__tests__,e2e}/**/*' + extensions,
      ...additional,
    ],
  };
}
