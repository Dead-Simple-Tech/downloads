# Stable download manifests

The website reads each product's `stable.json` from this directory at request
time. GitHub Actions creates these files when a supported stable release ships.

For Strata, upload the tested production Linux AMD64 DEB and x86-64 RPM and the
build's original `SHA256SUMS`. Publish the release with a tag like
`strata-v1.0.0`. The workflow checks both installers against their GitHub
digests and the uploaded checksums before updating the feed. GitHub may replace
the Debian candidate filename's tilde when uploading.

Mark Sandbox and preview builds as prereleases and use a tag like
`strata-linux-sandbox-4.1`. Publish production installers with a stable tag
only after testing them locally. The workflow checks the release metadata and
file integrity. The person publishing the release selects the Polar build.

To retry a published release, run **Update stable download manifest** with the
tag. An older version cannot replace a newer stable manifest.
