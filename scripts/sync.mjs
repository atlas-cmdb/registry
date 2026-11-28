#!/usr/bin/env node
// Adds a version entry for every new release in the source repositories (sources.json).
// A release counts when its tag is `<package>-v<version>` and it has `<package>-<version>.atlasx`.
// Entries are verified against the publisher's keys in publishers.json by `atlas-ext registry
// entry`; an existing entry is never rewritten. The workflow opens a pull request with the
// result, and merging it publishes the versions.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const cli = process.env.ATLAS_EXT ?? 'atlas-ext';
const token = process.env.GITHUB_TOKEN;
const sources = JSON.parse(readFileSync('sources.json', 'utf8'));
const publishers = JSON.parse(readFileSync('publishers.json', 'utf8'));
const work = mkdtempSync(join(tmpdir(), 'registry-sync-'));
const added = [];

async function github(path) {
	const response = await fetch(`https://api.github.com${path}`, {
		headers: {
			accept: 'application/vnd.github+json',
			...(token ? { authorization: `Bearer ${token}` } : {})
		}
	});
	if (!response.ok) throw new Error(`GitHub ${path}: ${response.status}`);
	return response.json();
}

for (const source of sources) {
	const keys = publishers[source.publisher]?.keys ?? [];
	if (keys.length === 0) throw new Error(`${source.repo}: publisher ${source.publisher} has no keys`);
	const keyFile = join(work, `${source.publisher}.pub`);
	writeFileSync(keyFile, keys[0]);
	const releases = await github(`/repos/${source.repo}/releases?per_page=100`);
	for (const release of releases) {
		if (release.draft || release.prerelease) continue;
		const match = /^([a-z][a-z0-9-]*)-v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/.exec(release.tag_name);
		if (!match || !source.packages.includes(match[1])) continue;
		const [, id, version] = match;
		if (existsSync(join('packages', id, `${version}.json`))) continue;
		const asset = release.assets.find((candidate) => candidate.name === `${id}-${version}.atlasx`);
		if (!asset) continue;
		const file = join(work, asset.name);
		const download = await fetch(asset.browser_download_url);
		if (!download.ok) throw new Error(`${asset.browser_download_url}: ${download.status}`);
		writeFileSync(file, Buffer.from(await download.arrayBuffer()));
		// try every key of the publisher
		let done = false;
		for (const key of keys) {
			writeFileSync(keyFile, key);
			try {
				const args = ['registry', 'entry', file, '--url', asset.browser_download_url, '--pub', keyFile, '--out', '.'];
				if (cli.endsWith('.js')) execFileSync(process.execPath, [cli, ...args], { stdio: 'inherit' });
				else execFileSync(cli, args, { stdio: 'inherit' });
				done = true;
				break;
			} catch {
				/* next key */
			}
		}
		if (!done) throw new Error(`${id} ${version}: not signed by a key of ${source.publisher}`);
		const entryPath = join('packages', id, `${version}.json`);
		const entry = JSON.parse(readFileSync(entryPath, 'utf8'));
		entry.published_at = release.published_at;
		writeFileSync(entryPath, `${JSON.stringify(entry, null, '\t')}\n`);
		added.push(`${id} ${version}`);
	}
}

console.log(added.length ? `added: ${added.join(', ')}` : 'no new releases');
if (process.env.GITHUB_OUTPUT) writeFileSync(process.env.GITHUB_OUTPUT, `added=${added.join(', ')}\n`, { flag: 'a' });
