#!/usr/bin/env node
// Mechanical checks that used to live only as prose in AGENTS.md.
// Each check fails the process when the invariant drifts.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const failures = [];

function fail(message) {
	failures.push(message);
}

function walk(dir, pred, out = []) {
	for (const entry of readdirSync(dir)) {
		if (entry === 'node_modules' || entry === 'dist' || entry === '.git' || entry === 'vendor') continue;
		const path = join(dir, entry);
		const stat = statSync(path);
		if (stat.isDirectory()) walk(path, pred, out);
		else if (pred(path)) out.push(path);
	}
	return out;
}

function checkNoGoWork() {
	const path = join(root, 'go.work');
	try {
		statSync(path);
		fail('go.work exists at the repo root; Go commands must run from comet-sdk/ or cometmind/');
	} catch {
		// absent is the invariant
	}
}

function checkGeneratedHeaders() {
	const generated = [
		...walk(join(root, 'cometmind/internal/apigen'), (p) => p.endsWith('.gen.go')),
		...walk(join(root, 'cometmind/internal/db'), (p) => p.endsWith('.sql.go') || p.endsWith('/db.go') || p.endsWith('/models.go'))
	];
	for (const path of generated) {
		const head = readFileSync(path, 'utf8').slice(0, 400);
		if (!head.includes('DO NOT EDIT')) {
			fail(`${relative(root, path)} is generated but has no DO NOT EDIT header`);
		}
	}
	const sqlc = generated.filter((p) => p.includes('/internal/db/'));
	for (const path of sqlc) {
		const head = readFileSync(path, 'utf8').split('\n')[0];
		if (!head.includes('sqlc')) {
			fail(`${relative(root, path)} sqlc header missing`);
		}
	}
}

function checkIpcStringLiterals() {
	const electron = join(root, 'cometline/electron/src');
	const files = walk(electron, (p) => p.endsWith('.ts') && !p.endsWith('.test.ts') && !p.endsWith('ipc-channels.ts'));
	const channel = /['"`]cometline:[a-z0-9-]+['"`]/;
	for (const path of files) {
		const lines = readFileSync(path, 'utf8').split('\n');
		lines.forEach((line, index) => {
			if (line.trim().startsWith('//') || line.trim().startsWith('*')) return;
			if (channel.test(line)) {
				fail(`${relative(root, path)}:${index + 1} hardcodes an IPC channel; use ipc-channels.ts`);
			}
		});
	}
}

function checkReducerHandlesStreamTypes() {
	const typesPath = join(root, 'cometline/src/lib/generated/cometmind-api/types.gen.ts');
	const types = readFileSync(typesPath, 'utf8');
	const start = types.indexOf('export type StreamEvent =');
	const nextExport = types.indexOf('\nexport type ', start + 1);
	const block = types.slice(start, nextExport === -1 ? undefined : nextExport);
	const kinds = new Set();
	for (const match of block.matchAll(/type\?: '([^']+)'/g)) {
		for (const kind of match[1].split('|').map((part) => part.trim().replace(/'/g, ''))) {
			if (kind) kinds.add(kind);
		}
	}
	// Union members written as type: 'a' | 'b' on their own line inside the intersection.
	for (const match of block.matchAll(/type: '([^']+(?:' \| ')*)'/g)) {
		for (const kind of match[1].split('|').map((part) => part.trim().replace(/'/g, ''))) {
			if (kind) kinds.add(kind);
		}
	}
	if (kinds.size < 10) {
		fail(`parsed only ${kinds.size} StreamEvent kinds from types.gen.ts`);
		return;
	}

	const surfaces = [
		join(root, 'cometline/src/lib/reducers/chat.ts'),
		join(root, 'cometline/src/routes/+layout.svelte'),
		join(root, 'cometline/src/lib/sessions/session-runtime-events.ts')
	];
	const handled = new Set();
	for (const path of surfaces) {
		const text = readFileSync(path, 'utf8');
		for (const match of text.matchAll(/['"]([a-z_]+)['"]/g)) {
			if (kinds.has(match[1])) handled.add(match[1]);
		}
	}
	for (const kind of kinds) {
		if (!handled.has(kind)) {
			fail(`StreamEvent kind ${kind} is not referenced by the chat reducer, layout, or session runtime handler`);
		}
	}
}

function checkMigrationNumber() {
	// A hardcoded "through NNNN" restates the migrations directory and goes stale.
	// Schema equivalence is TestMigrationsFromV1MatchFreshSchema, not a sentence.
	const ceiling = /through \d{4}/;
	const docs = walk(root, (p) => p.endsWith('.md') && !p.includes('/node_modules/') && !p.includes('/dist/'));
	for (const path of docs) {
		const text = readFileSync(path, 'utf8');
		if (ceiling.test(text)) {
			fail(`${relative(root, path)} hardcodes a migration ceiling; point at internal/db/migrations instead`);
		}
	}
}

checkNoGoWork();
checkGeneratedHeaders();
checkIpcStringLiterals();
checkReducerHandlesStreamTypes();
checkMigrationNumber();

if (failures.length > 0) {
	console.error('Repo invariant checks failed:\n');
	for (const line of failures) console.error(`  ${line}`);
	process.exit(1);
}

console.log('Repo invariant checks passed.');
