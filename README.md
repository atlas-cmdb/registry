# Atlas extension registry

The official, signed index of [Atlas](https://github.com/atlas-cmdb) extensions, served at
<https://registry.atlas-cmdb.com/index.json>. This repository holds **only the index**: extension
code lives in its authors' repositories (official ones in
[atlas-cmdb/extensions](https://github.com/atlas-cmdb/extensions)); the index references their
releases by URL, size, sha256 and package digest.

The same site serves the [Atlas device library](https://github.com/atlas-cmdb/device-templates) at
<https://registry.atlas-cmdb.com/device-templates/>. **publish** builds it from the last
device-templates commit whose Build workflow succeeded; **sync releases** starts **publish** when
there is a newer one than the served `device-templates/version.json`.

**sync releases** runs as soon as a source has something new: device-templates (after a
successful Build on main) and atlas-cmdb/extensions (after a release) start it with their
`notify-registry` workflow. It also runs hourly as a fallback, but GitHub often skips scheduled
runs, so don't rely on the schedule alone. They do it with the **Atlas registry sync** GitHub
App (*Actions: read and write*, installed on this repository only): each source repository has
its Client ID in the `REGISTRY_APP_CLIENT_ID` variable and a private key in the
`REGISTRY_APP_PRIVATE_KEY` secret. Without them they warn and leave the work to the schedule.

## Trust

- `index.json.sig` signs `atlas-index-v1\n<sha256 of index.json>` with the registry key. Atlas pins
  the public key ([`keys/registry.pub`](keys/registry.pub), key id `8911c5270c75f6ae`) in its code
  and never trusts a key fetched from this site.
- Every package is also signed by its publisher. `publishers.json` lists the publisher keys; Atlas
  accepts them only for packages installed from this registry.
- The index has a monotonically increasing `serial` (Atlas refuses older ones) and expires after
  30 days (Atlas installs nothing from an expired index). The publish workflow re-signs weekly.
- A compromise of DNS or Pages can block updates, but cannot get code onto instances.

## Layout

```
registry.json                  { "name": "atlas-cmdb" }
publishers.json                publisher id → name and ed25519 public keys
sources.json                   repositories whose releases are synced
packages/<id>/package.json     name, description, publisher, homepage, icon
packages/<id>/<version>.json   one entry per published version; never edited
site/index.html                the landing page
keys/registry.pub              the registry's public key
```

## Publishing a version

1. Tag a release in the source repository (`<id>-v<version>`); its CI builds the image and the
   signed `.atlasx` and attaches it to the release.
2. **sync releases** (started by the release, or hourly) verifies the package against the
   publisher's keys, adds `packages/<id>/<version>.json` and opens a pull request.
3. Review the entry (scopes, image) and merge. **publish** builds, signs and deploys the index.

To withdraw a version, set `"yanked": true` in its entry: Atlas no longer offers or auto-updates
to it, existing installs keep running.

Third-party extensions are added the same way: their repository goes in `sources.json` and their
publisher key in `publishers.json`, both by pull request.

## Secrets

- `ATLAS_REGISTRY_KEY`: the registry's ed25519 private key (PEM), used by **publish** only.
