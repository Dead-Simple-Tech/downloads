import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const stableTag = /^(strata)-v((?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*))$/;
const downloads = 'https://github.com/Dead-Simple-Tech/downloads/releases';

function requiredAsset(assets, matches, label) {
  const matching = assets.filter(asset => asset.state === 'uploaded' && matches(asset.name));
  if (matching.length !== 1) {
    throw new Error(`Expected exactly one uploaded ${label}.`);
  }
  return matching[0];
}

export async function createManifest(release, current, readChecksums) {
  const tag = release.tag_name;
  const match = stableTag.exec(tag);
  if (!match || release.draft || release.prerelease) return null;

  const [, product, version] = match;
  if (current && version.localeCompare(current.version, 'en', { numeric: true }) < 0) return null;

  const releaseUrl = `${downloads}/tag/${tag}`;
  const assetUrl = asset => {
    const expected = `${downloads}/download/${tag}/${encodeURIComponent(asset.name)}`;
    if (asset.browser_download_url !== expected) throw new Error(`Unexpected URL for ${asset.name}.`);
    return expected;
  };

  const escapedVersion = version.replaceAll('.', '\\.');
  const debName = new RegExp(`^${product}_${escapedVersion}(?:[.~]rc[0-9.]+)?_amd64\\.deb$`);
  const rpmName = new RegExp(`^${product}-${escapedVersion}-[0-9]+(?:\\.rc[0-9.]+)?\\.x86_64\\.rpm$`);
  const deb = requiredAsset(release.assets, name => debName.test(name), 'DEB installer');
  const rpm = requiredAsset(release.assets, name => rpmName.test(name), 'RPM installer');
  const sums = requiredAsset(release.assets, name => name === 'SHA256SUMS', 'SHA256SUMS asset');
  const checksumsUrl = assetUrl(sums);
  const checksums = await readChecksums(checksumsUrl);
  if (sums.digest !== 'sha256:' + createHash('sha256').update(checksums).digest('hex')) {
    throw new Error('Checksum mismatch for SHA256SUMS.');
  }

  const hashes = new Map();
  for (const line of checksums.trimEnd().split(/\r?\n/)) {
    const entry = /^([0-9a-f]{64}) [ *]([a-z0-9._~-]+)$/i.exec(line);
    if (!entry) throw new Error('Invalid SHA256SUMS entry.');
    // GitHub replaces the tilde in Debian candidate filenames with a period.
    const name = entry[2].replace('~rc', '.rc');
    if (hashes.has(name)) throw new Error(`Duplicate checksum for ${name}.`);
    hashes.set(name, entry[1].toLowerCase());
  }

  const installers = [[deb, 'deb'], [rpm, 'rpm']].map(([asset, format]) => {
    const sha256 = hashes.get(asset.name.replace('~rc', '.rc'));
    if (!sha256 || asset.digest !== 'sha256:' + sha256) {
      throw new Error(`Checksum mismatch for ${asset.name}.`);
    }
    return { platform: 'linux', architecture: 'x64', format, url: assetUrl(asset), sha256 };
  });
  return { schemaVersion: 1, product, channel: 'stable', version, releaseUrl, checksumsUrl, installers };
}

async function updateManifest(tag) {
  const match = stableTag.exec(tag);
  if (!match) {
    console.log('Skipping tag outside the supported stable release format.');
    return;
  }
  const releaseResponse = await fetch(
    `https://api.github.com/repos/Dead-Simple-Tech/downloads/releases/tags/${tag}`,
    {
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${process.env.GH_TOKEN}` },
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (!releaseResponse.ok) throw new Error(`Could not read release (HTTP ${releaseResponse.status}).`);
  const release = await releaseResponse.json();
  if (release.tag_name !== tag) throw new Error('GitHub returned an unexpected release tag.');

  const path = `manifests/${match[1]}/stable.json`;
  const current = await readFile(path, 'utf8').then(JSON.parse, error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  const manifest = await createManifest(release, current, async url => {
    const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`Could not download SHA256SUMS (HTTP ${response.status}).`);
    return response.text();
  });

  if (!manifest) {
    console.log('Skipping draft, prerelease, or older stable release.');
    return;
  }
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(manifest, null, 2) + '\n');
}

if (import.meta.main) await updateManifest(process.argv[2]);
