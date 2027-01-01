import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

/**
 * Three files carry the version and nothing reads all three: the bundle
 * (`tauri.conf.json` — the number the updater compares), the crate
 * (`Cargo.toml` — what the binary reports about itself) and `package.json`
 * (what the rail shows as `__APP_VERSION__`). A drift between them is
 * invisible here and only shows from outside: an installer that re-offers its
 * own version forever, or a window naming a version nobody shipped.
 *
 * `release.yml` refuses a tag that disagrees with all three. This refuses the
 * mismatch before there is a tag to disagree with.
 */
const root = process.cwd().replace(/\\/g, '/');

function read(relative: string): string {
  return readFileSync(`${root}/${relative}`, 'utf8');
}

describe('the version', () => {
  const pkg = (JSON.parse(read('package.json')) as { version: string }).version;
  const bundle = (JSON.parse(read('src-tauri/tauri.conf.json')) as { version: string }).version;
  // The first `version = "…"` is `[package]`'s; dependency tables never use
  // that bare form.
  const crate = read('src-tauri/Cargo.toml').match(/^version = "(.+)"/m)?.[1];

  it('is one number in package.json, tauri.conf.json and Cargo.toml', () => {
    expect(crate).toBeDefined();
    expect({ bundle, crate }).toEqual({ bundle: pkg, crate: pkg });
  });

  it('is a SemVer the updater can compare', () => {
    // No `semver` dependency for one shape check: what matters is that the
    // updater's precedence rule has three numeric fields to read.
    expect(pkg).toMatch(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);
  });

  it('names a numeric MSI version whenever the app version has a prerelease', () => {
    const conf = JSON.parse(read('src-tauri/tauri.conf.json')) as {
      bundle?: { windows?: { wix?: { version?: string } } };
    };
    const wix = conf.bundle?.windows?.wix?.version;
    if (pkg.includes('-')) {
      // WiX cannot take a prerelease — the bundler bails and the whole build
      // fails — while NSIS silently drops it. `wix.version` is the override
      // that keeps both installers coming out of one build; its cost (a
      // ProductVersion that must keep rising) is in docs/agents/update.md.
      expect(wix).toMatch(/^\d+\.\d+\.\d+(?:\.\d+)?$/);
    }
  });
});
