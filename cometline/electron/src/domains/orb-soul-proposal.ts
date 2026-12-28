import { createHash } from 'node:crypto';

import { ORB_FACE_TOKEN, ORB_JOB } from '../../../src/lib/personas/builtins.js';
import type {
	DeleteCustomPersonaResult,
	ReadPersonaSoulResult,
	SaveCustomPersonaResult
} from '../shared/api.js';
import type { PersonaDependencies } from './personas.js';

export const ORB_SOUL_PROPOSED_FILENAME = 'SOUL.proposed.md';
export const ORB_SOUL_PROPOSAL_META_FILENAME = 'SOUL.proposal.json';
export const ORB_SOUL_HISTORY_DIR = 'history';
export const ORB_SOUL_PROPOSAL_MAX_BYTES = 16 << 10;

export interface OrbSoulProposalMeta {
	reason: string;
	proposed_at: number;
	base_hash: string;
}

export type OrbSoulProposalState =
	| { ok: true; hasProposal: false }
	| {
			ok: true;
			hasProposal: true;
			meta: OrbSoulProposalMeta;
			currentContent: string;
			proposedContent: string;
			stale: boolean;
	  }
	| { ok: false; error: string };

export type OrbSoulHistoryEntry = { id: string; createdAt: number };

type OrbSoulProposalDeps = {
	fs: PersonaDependencies['fs'] & Pick<typeof import('node:fs'), 'watch'>;
	path: PersonaDependencies['path'];
	homedir: PersonaDependencies['homedir'];
	resolveSystemPromptPath: (personaId?: unknown, settings?: unknown) => string;
	readPersonaSoul: (personaId: unknown) => Promise<ReadPersonaSoulResult>;
	saveCustomPersona: (payload: {
		id?: unknown;
		name?: unknown;
		soulMarkdown?: unknown;
		avatarDataUrl?: unknown;
		avatarToken?: unknown;
		job?: unknown;
	}) => Promise<SaveCustomPersonaResult>;
	getSettings: PersonaDependencies['getSettings'];
	broadcastOrbSoulProposalChanged?: () => void;
};

function orbPersonaDir(deps: OrbSoulProposalDeps) {
	return deps.path.join(deps.homedir(), '.cometmind', 'personas', 'orb');
}

function hashBytes(buffer: Buffer) {
	return createHash('sha256').update(buffer).digest('hex');
}

async function liveSoulHash(deps: OrbSoulProposalDeps): Promise<string> {
	const soulPath = deps.resolveSystemPromptPath('orb', deps.getSettings());
	const raw = await deps.fs.promises.readFile(soulPath);
	return hashBytes(raw);
}

async function readJsonFile<T>(deps: OrbSoulProposalDeps, filePath: string): Promise<T | null> {
	try {
		const raw = await deps.fs.promises.readFile(filePath, 'utf8');
		return JSON.parse(raw) as T;
	} catch {
		return null;
	}
}

function notifyChanged(deps: OrbSoulProposalDeps) {
	deps.broadcastOrbSoulProposalChanged?.();
}

export function createOrbSoulProposal(deps: OrbSoulProposalDeps) {
	async function getOrbSoulProposal(): Promise<OrbSoulProposalState> {
		const dir = orbPersonaDir(deps);
		const metaPath = deps.path.join(dir, ORB_SOUL_PROPOSAL_META_FILENAME);
		const proposedPath = deps.path.join(dir, ORB_SOUL_PROPOSED_FILENAME);
		const meta = await readJsonFile<OrbSoulProposalMeta>(deps, metaPath);
		if (!meta?.base_hash) {
			return { ok: true, hasProposal: false };
		}
		let proposedContent = '';
		try {
			proposedContent = String(await deps.fs.promises.readFile(proposedPath, 'utf8')).replace(
				/\n$/,
				''
			);
		} catch {
			return { ok: false, error: 'Proposal metadata exists but SOUL text is missing.' };
		}
		const current = await deps.readPersonaSoul('orb');
		if (!current.ok) {
			return { ok: false, error: current.error };
		}
		let stale = false;
		try {
			stale = (await liveSoulHash(deps)) !== meta.base_hash;
		} catch {
			stale = true;
		}
		return {
			ok: true,
			hasProposal: true,
			meta,
			currentContent: current.content,
			proposedContent,
			stale
		};
	}

	async function rejectOrbSoulProposal(): Promise<{ ok: true } | { ok: false; error: string }> {
		const dir = orbPersonaDir(deps);
		await Promise.all([
			deps.fs.promises.rm(deps.path.join(dir, ORB_SOUL_PROPOSED_FILENAME), { force: true }),
			deps.fs.promises.rm(deps.path.join(dir, ORB_SOUL_PROPOSAL_META_FILENAME), {
				force: true
			})
		]);
		notifyChanged(deps);
		return { ok: true };
	}

	async function backupLiveSoul(): Promise<OrbSoulHistoryEntry> {
		const soulPath = deps.resolveSystemPromptPath('orb', deps.getSettings());
		const raw = await deps.fs.promises.readFile(soulPath);
		const dir = deps.path.join(orbPersonaDir(deps), ORB_SOUL_HISTORY_DIR);
		await deps.fs.promises.mkdir(dir, { recursive: true });
		const createdAt = Math.floor(Date.now() / 1000);
		const id = `${createdAt}-${hashBytes(raw).slice(0, 12)}`;
		await deps.fs.promises.writeFile(deps.path.join(dir, `${id}.md`), raw, { mode: 0o600 });
		return { id, createdAt };
	}

	async function approveOrbSoulProposal(): Promise<SaveCustomPersonaResult> {
		const state = await getOrbSoulProposal();
		if (!state.ok) return { ok: false, error: state.error };
		if (!state.hasProposal) return { ok: false, error: 'No pending SOUL proposal.' };
		if (state.stale) {
			return {
				ok: false,
				error: 'This proposal is stale because the live SOUL changed. Reject it and ask Orb to propose again.'
			};
		}
		await backupLiveSoul();
		const settings = deps.getSettings();
		const override = settings.app?.personas?.custom?.find((row) => row.id === 'orb');
		const result = await deps.saveCustomPersona({
			id: 'orb',
			name: override?.name?.trim() || 'Orb',
			job: override?.job?.trim() || ORB_JOB,
			soulMarkdown: state.proposedContent,
			avatarToken: override?.avatarToken || ORB_FACE_TOKEN
		});
		if (!result.ok) return result;
		await rejectOrbSoulProposal();
		notifyChanged(deps);
		return result;
	}

	async function listOrbSoulHistory(): Promise<OrbSoulHistoryEntry[]> {
		const historyDir = deps.path.join(orbPersonaDir(deps), ORB_SOUL_HISTORY_DIR);
		let entries;
		try {
			entries = await deps.fs.promises.readdir(historyDir, { withFileTypes: true });
		} catch {
			return [];
		}
		const out: OrbSoulHistoryEntry[] = [];
		for (const entry of entries) {
			if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
			const id = entry.name.slice(0, -3);
			const stat = await deps.fs.promises.stat(deps.path.join(historyDir, entry.name));
			out.push({ id, createdAt: Math.floor(stat.mtimeMs / 1000) });
		}
		return out.sort((a, b) => b.createdAt - a.createdAt);
	}

	async function restoreOrbSoulHistory(
		id: string
	): Promise<SaveCustomPersonaResult | DeleteCustomPersonaResult> {
		const clean = String(id || '').trim();
		if (!clean || clean.includes('/') || clean.includes('..')) {
			return { ok: false, error: 'Invalid history entry.' };
		}
		const historyPath = deps.path.join(
			orbPersonaDir(deps),
			ORB_SOUL_HISTORY_DIR,
			`${clean}.md`
		);
		let soulMarkdown = '';
		try {
			soulMarkdown = String(await deps.fs.promises.readFile(historyPath, 'utf8')).trim();
		} catch {
			return { ok: false, error: 'History entry not found.' };
		}
		if (!soulMarkdown) return { ok: false, error: 'History entry is empty.' };
		await backupLiveSoul();
		const settings = deps.getSettings();
		const override = settings.app?.personas?.custom?.find((row) => row.id === 'orb');
		return deps.saveCustomPersona({
			id: 'orb',
			name: override?.name?.trim() || 'Orb',
			job: override?.job?.trim() || ORB_JOB,
			soulMarkdown,
			avatarToken: override?.avatarToken || ORB_FACE_TOKEN
		});
	}

	function watchOrbSoulProposal(onChange: () => void) {
		const dir = orbPersonaDir(deps);
		try {
			deps.fs.mkdirSync(dir, { recursive: true });
		} catch {
			/* ignore */
		}
		try {
			return deps.fs.watch(dir, (_event: string, filename: string | null) => {
				const name = String(filename || '');
				if (
					name === ORB_SOUL_PROPOSED_FILENAME ||
					name === ORB_SOUL_PROPOSAL_META_FILENAME ||
					name === 'SOUL.md'
				) {
					onChange();
				}
			});
		} catch {
			return null;
		}
	}

	return {
		getOrbSoulProposal,
		approveOrbSoulProposal,
		rejectOrbSoulProposal,
		listOrbSoulHistory,
		restoreOrbSoulHistory,
		watchOrbSoulProposal,
		orbPersonaDir
	};
}
