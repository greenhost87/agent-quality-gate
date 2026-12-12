import { describe, expect, it } from 'bun:test';

import {
  parseGithubRelease,
  releaseApiUrl,
  selectReleaseTarballAsset,
} from '#system/scripts/install-local/download-release.ts';

describe('github-release', () => {
  it('builds latest and tagged API URLs', () => {
    expect(releaseApiUrl(undefined)).toBe(
      'https://api.github.com/repos/greenhost87/agent-quality-gate/releases/latest',
    );
    expect(releaseApiUrl('0.3.5')).toBe(
      'https://api.github.com/repos/greenhost87/agent-quality-gate/releases/tags/v0.3.5',
    );
    expect(releaseApiUrl('v0.3.5')).toBe(
      'https://api.github.com/repos/greenhost87/agent-quality-gate/releases/tags/v0.3.5',
    );
  });

  it('selects the exact version and platform, ignoring source and other platform archives', () => {
    const release = parseGithubRelease({
      tag_name: 'v0.3.5',
      assets: [
        { name: 'notes.txt', browser_download_url: 'https://example.test/notes.txt' },
        {
          name: 'agent-quality-gate-0.3.5.tgz',
          browser_download_url: 'https://example.test/agent-quality-gate-0.3.5.tgz',
        },
        {
          name: 'agent-quality-gate-0.3.5-linux-arm64.tar.gz',
          browser_download_url: 'https://example.test/arm64',
        },
        {
          name: 'agent-quality-gate-0.3.4-linux-x64.tar.gz',
          browser_download_url: 'https://example.test/old',
        },
        {
          name: 'agent-quality-gate-0.3.5-linux-x64.tar.gz',
          browser_download_url: 'https://example.test/x64',
        },
      ],
    });
    expect(selectReleaseTarballAsset(release, 'linux-x64')).toEqual({
      name: 'agent-quality-gate-0.3.5-linux-x64.tar.gz',
      browser_download_url: 'https://example.test/x64',
    });
  });

  it('fails when the release has no tarball asset', () => {
    const release = parseGithubRelease({ tag_name: 'v0.3.5', assets: [] });
    expect(() => selectReleaseTarballAsset(release, 'darwin-arm64')).toThrow(
      /no agent-quality-gate-0.3.5-darwin-arm64.tar.gz/,
    );
  });
});
