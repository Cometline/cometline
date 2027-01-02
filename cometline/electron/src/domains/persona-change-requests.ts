import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

import type { SaveCustomPersonaResult } from '../shared/api.js';

// File names must match cometmind/internal/tools/spaces/save_persona.go.
const DESKTOP_PID = 'desktop.pid';
const REQUEST_SUFFIX = '.request.json';
const CLAIMED_SUFFIX = '.claimed.json';
const RESULT_SUFFIX = '.result.json';
const FALLBACK_POLL_MS = 1000;

const requestSchema = z
	.object({
		id: z.string().min(1),
		name: z.string(),
		job: z.string().optional(),
		soul_markdown: z.string()
	})
	.strict();

export interface PersonaChangeRequest {
	id: string;
	name: string;
	job?: string;
	soulMarkdown: string;
}

function publish(file: string, content: string) {
	const tmp = `${file}.tmp`;
	fs.writeFileSync(tmp, content, { mode: 0o600 });
	fs.renameSync(tmp, file);
}

/** Applies persona change requests that CometMind leaves in a mailbox directory. */
export function createChangeRequestInbox(
	directory: string,
	apply: (request: PersonaChangeRequest) => Promise<SaveCustomPersonaResult>
) {
	let watcher: fs.FSWatcher | null = null;
	let timer: ReturnType<typeof setInterval> | null = null;
	let draining = false;

	async function handle(file: string) {
		let payload: unknown;
		try {
			payload = JSON.parse(fs.readFileSync(file, 'utf8'));
		} catch {
			return { ok: false, error: 'Invalid persona change request.' };
		}
		const parsed = requestSchema.safeParse(payload);
		if (!parsed.success) return { ok: false, error: 'Invalid persona change request.' };
		const { id, name, job, soul_markdown } = parsed.data;
		try {
			const result = await apply({ id, name, job, soulMarkdown: soul_markdown });
			if (!result.ok) return { ok: false, error: result.error };
			const { persona } = result;
			return {
				ok: true,
				persona: { id: persona.id, name: persona.name, job: persona.job ?? '' }
			};
		} catch (error) {
			return {
				ok: false,
				error: error instanceof Error ? error.message : 'Could not save persona.'
			};
		}
	}

	async function drain() {
		if (draining) return;
		draining = true;
		try {
			for (const entry of fs.readdirSync(directory)) {
				if (!timer) return;
				if (!entry.endsWith(REQUEST_SUFFIX)) continue;
				const base = path.join(directory, entry.slice(0, -REQUEST_SUFFIX.length));
				const claimed = base + CLAIMED_SUFFIX;
				try {
					// CometMind withdraws a request by deleting it; only one side wins.
					fs.renameSync(base + REQUEST_SUFFIX, claimed);
				} catch {
					continue;
				}
				publish(base + RESULT_SUFFIX, JSON.stringify(await handle(claimed)));
				fs.rmSync(claimed, { force: true });
			}
		} catch (error) {
			console.error('Could not process persona change requests:', error);
		} finally {
			draining = false;
		}
	}

	function clear() {
		for (const entry of fs.readdirSync(directory)) {
			fs.rmSync(path.join(directory, entry), { recursive: true, force: true });
		}
	}

	return {
		start() {
			if (timer) return;
			fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
			clear();
			timer = setInterval(() => void drain(), FALLBACK_POLL_MS);
			timer.unref();
			try {
				watcher = fs.watch(directory, () => void drain());
				watcher.on('error', () => watcher?.close());
			} catch {
				watcher = null;
			}
			publish(path.join(directory, DESKTOP_PID), String(process.pid));
		},
		stop() {
			if (!timer) return;
			clearInterval(timer);
			timer = null;
			watcher?.close();
			watcher = null;
			fs.rmSync(path.join(directory, DESKTOP_PID), { force: true });
		}
	};
}
