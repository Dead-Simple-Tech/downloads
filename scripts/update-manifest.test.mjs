import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { createManifest } from './update-manifest.mjs';

const tag = 'strata-v1.0.0';
const releaseUrl = 'https://github.com/Dead-Simple-Tech/downloads/releases/tag/' + tag;
const deb = 'strata_1.0.0.rc4.1_amd64.deb';
const rpm = 'strata-1.0.0-0.rc4.1.x86_64.rpm';
const checksums = `${'a'.repeat(64)}  ${deb.replace('.rc', '~rc')}\n${'b'.repeat(64)}  ${rpm}\n`;
const checksumDigest = createHash('sha256').update(checksums).digest('hex');
const asset = (name, digest) => ({
  name, state: 'uploaded', digest: 'sha256:' + digest,
  browser_download_url: `https://github.com/Dead-Simple-Tech/downloads/releases/download/${tag}/${name}`,
});
const release = {
  tag_name: tag, html_url: releaseUrl, draft: false, prerelease: false,
  assets: [asset(deb, 'a'.repeat(64)), asset(rpm, 'b'.repeat(64)), asset('SHA256SUMS', checksumDigest)],
};

test('publishes the installer pair and accepts the GitHub rewrite of a Debian candidate filename', async () => {
  const manifest = await createManifest(release, null, async () => checksums);
  assert.equal(manifest.version, '1.0.0');
  assert.equal(manifest.releaseUrl, releaseUrl);
  assert.deepEqual(manifest.installers.map(({ platform, architecture, format, sha256 }) =>
    [platform, architecture, format, sha256]), [
    ['linux', 'x64', 'deb', 'a'.repeat(64)],
    ['linux', 'x64', 'rpm', 'b'.repeat(64)],
  ]);
});

test('skips drafts, prereleases, Sandbox aliases, and older release retries before downloading anything', async () => {
  for (const [candidate, current] of [
    [{ ...release, draft: true }, null],
    [{ ...release, prerelease: true }, null],
    [{ ...release, tag_name: 'strata-linux-sandbox-4.1' }, null],
    [{ ...release, tag_name: 'strata-v1.0.0-sandbox' }, null],
    [release, { version: '1.1.0' }],
  ]) {
    assert.equal(await createManifest(candidate, current, () => assert.fail('unexpected download')), null);
  }
});

test('rejects missing installers and a checksum that disagrees with GitHub', async () => {
  await assert.rejects(createManifest({ ...release, assets: release.assets.filter(a => a.name !== rpm) },
    null, () => assert.fail('unexpected download')), /RPM installer/);
  const assets = [asset(deb, 'c'.repeat(64)), ...release.assets.slice(1)];
  await assert.rejects(createManifest({ ...release, assets }, null, async () => checksums), /Checksum mismatch/);
  await assert.rejects(createManifest(release, null, async () => 'truncated'), /Checksum mismatch/);
});
