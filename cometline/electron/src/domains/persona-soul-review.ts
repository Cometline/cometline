import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import type {
	DeleteCustomPersonaResult,
	ReadPersonaSoulResult,
	SaveCustomPersonaResult,
	SoulHistoryEntry,
	SoulProposal,
	SoulProposalMeta,
	SoulReview
} from '../shared/api.js';

const PROPOSED_FILENAME = 'SOUL.proposed.md';
const PROPOSAL_META_FILENAME = 'SOUL.proposal.json';
const HISTORY_DIR = 'history';
/** Matches maxProposedSoulBytes in cometmind/internal/tools/spaces (16 KiB). */
export const SOUL_PROPOSAL_MAX_BYTES = 16 << 10;

interface ReviewTarget {
	id: string;
	name: string;
	directory: string;
	livePath: string;
}

function hashBytes(buffer: Buffer) {
	return createHash('sha256').update(buffer).digest('hex');
}

function displaySoulText(raw: string) {
	return raw.endsWith('\n') ? raw.slice(0, -1) : raw;
}

async function readMeta(directory: string): Promise<SoulProposalMeta | null> {
	try {
		const raw = await fs.readFile(path.join(directory, PROPOSAL_META_FILENAME), 'utf8');
		const meta = JSON.parse(raw) as SoulProposalMeta | null;
		return meta?.base_hash ? meta : null;
	} catch {
		return null;
	}
}

async function listHistory(directory: string): Promise<SoulHistoryEntry[]> {
	const historyDir = path.join(directory, HISTORY_DIR);
	let entries;
	try {
		entries = await fs.readdir(historyDir, { withFileTypes: true });
	} catch {
		return [];
	}
	const out: SoulHistoryEntry[] = [];
	for (const entry of entries) {
		if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
		const id = entry.name.slice(0, -3);
		const stat = await fs.stat(path.join(historyDir, entry.name));
		out.push({ id, createdAt: Math.floor(stat.mtimeMs / 1000) });
	}
	return out.sort((a, b) => b.createdAt - a.createdAt);
}

async function clearProposal(directory: string) {
	await Promise.all([
		fs.rm(path.join(directory, PROPOSED_FILENAME), { force: true }),
		fs.rm(path.join(directory, PROPOSAL_META_FILENAME), { force: true })
	]);
}

async function backupLiveSoul(target: ReviewTarget) {
	const raw = await fs.readFile(target.livePath);
	const dir = path.join(target.directory, HISTORY_DIR);
	await fs.mkdir(dir, { recursive: true });
	const id = `${Math.floor(Date.now() / 1000)}-${hashBytes(raw).slice(0, 12)}`;
	await fs.writeFile(path.join(dir, `${id}.md`), raw, { mode: 0o600 });
}

const notFound = { ok: false, error: 'Persona not found.' } as const;

export function createSoulReview(deps: {
	targets: () => ReviewTarget[];
	readSoul: (personaId: string) => Promise<ReadPersonaSoulResult>;
	replaceSoul: (personaId: string, soulMarkdown: string) => Promise<SaveCustomPersonaResult>;
	changed: () => void;
}) {
	// Two windows approving at once must not back up or apply the same proposal twice.
	let queue: Promise<unknown> = Promise.resolve();
	function serial<T>(task: () => Promise<T>): Promise<T> {
		const run = queue.then(task, task);
		queue = run.catch(() => undefined);
		return run;
	}

	const find = (personaId: unknown) => deps.targets().find((target) => target.id === personaId);

	async function readProposal(
		target: ReviewTarget
	): Promise<{ ok: true; proposal: SoulProposal | null } | { ok: false; error: string }> {
		const meta = await readMeta(target.directory);
		if (!meta) return { ok: true, proposal: null };
		let proposedRaw: string;
		try {
			proposedRaw = await fs.readFile(path.join(target.directory, PROPOSED_FILENAME), 'utf8');
		} catch {
			return { ok: false, error: 'Proposal metadata exists but SOUL text is missing.' };
		}
		const proposedContent = displaySoulText(proposedRaw);
		const current = await deps.readSoul(target.id);
		if (!current.ok) return current;
		let stale: boolean;
		try {
			stale = hashBytes(await fs.readFile(target.livePath)) !== meta.base_hash;
		} catch {
			stale = true;
		}
		return {
			ok: true,
			proposal: {
				meta,
				currentContent: displaySoulText(current.content),
				proposedContent,
				stale,
				oversized: Buffer.byteLength(proposedContent, 'utf8') > SOUL_PROPOSAL_MAX_BYTES
			}
		};
	}

	async function listSoulReviews(): Promise<SoulReview[]> {
		const reviews: SoulReview[] = [];
		for (const target of deps.targets()) {
			const history = await listHistory(target.directory).catch(() => []);
			const state = await readProposal(target);
			const proposal = state.ok ? state.proposal : null;
			if (!proposal && history.length === 0) continue;
			reviews.push({ personaId: target.id, personaName: target.name, proposal, history });
		}
		return reviews;
	}

	async function reject(target: ReviewTarget) {
		await clearProposal(target.directory);
		deps.changed();
	}

	async function replace(target: ReviewTarget, soulMarkdown: string) {
		await backupLiveSoul(target);
		return deps.replaceSoul(target.id, soulMarkdown);
	}

	return {
		listSoulReviews,
		approveSoulProposal: (personaId: unknown) =>
			serial(async (): Promise<SaveCustomPersonaResult> => {
				const target = find(personaId);
				if (!target) return notFound;
				const state = await readProposal(target);
				if (!state.ok) return state;
				const { proposal } = state;
				if (!proposal) return { ok: false, error: 'No pending SOUL proposal.' };
				if (proposal.stale) {
					return {
						ok: false,
						error: `This proposal is stale because the live SOUL changed. Reject it and ask ${target.name} to propose again.`
					};
				}
				if (proposal.oversized) {
					return { ok: false, error: 'Proposed SOUL exceeds size limit.' };
				}
				const result = await replace(target, proposal.proposedContent);
				if (result.ok) await reject(target);
				return result;
			}),
		rejectSoulProposal: (personaId: unknown) =>
			serial(async (): Promise<DeleteCustomPersonaResult> => {
				const target = find(personaId);
				if (!target) return notFound;
				await reject(target);
				return { ok: true };
			}),
		restoreSoulHistory: (personaId: unknown, entryId: unknown) =>
			serial(async (): Promise<SaveCustomPersonaResult> => {
				const target = find(personaId);
				if (!target) return notFound;
				const clean = String(entryId ?? '').trim();
				if (!clean || clean.includes('/') || clean.includes('..')) {
					return { ok: false, error: 'Invalid history entry.' };
				}
				let soulMarkdown: string;
				try {
					soulMarkdown = await fs.readFile(
						path.join(target.directory, HISTORY_DIR, `${clean}.md`),
						'utf8'
					);
				} catch {
					return { ok: false, error: 'History entry not found.' };
				}
				if (!soulMarkdown) return { ok: false, error: 'History entry is empty.' };
				const result = await replace(target, soulMarkdown);
				if (result.ok) deps.changed();
				return result;
			})
	};
}
