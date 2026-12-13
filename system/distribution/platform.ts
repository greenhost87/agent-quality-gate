import packageJson from '#package' with { type: 'json' };

const releaseMajor = packageJson.version.slice(0, packageJson.version.indexOf('.'));

export function assertReleaseMajor(version: string): void {
  if (
    !/^v?\d+\.\d+\.\d+$/u.test(version) ||
    version.replace(/^v/u, '').split('.')[0] !== releaseMajor
  ) {
    throw new Error(
      `Incompatible AQG version ${version}. Install AQG ${releaseMajor}.x in a new directory. See ${packageJson.homepage}/blob/v${packageJson.version}/docs/installation.md.`,
    );
  }
}

export const RELEASE_PLATFORMS = [
  'darwin-arm64',
  'darwin-x64',
  'linux-arm64',
  'linux-x64',
] as const;

export function releasePlatform(platform = process.platform, arch = process.arch): string {
  const target = `${platform}-${arch}`;
  if (!RELEASE_PLATFORMS.some((supported) => supported === target)) {
    throw new Error(`agent-quality-gate: unsupported platform ${target}`);
  }
  return target;
}

export function standaloneArchiveName(version: string, platform = releasePlatform()): string {
  return `agent-quality-gate-${version.replace(/^v/u, '')}-${platform}.tar.gz`;
}
