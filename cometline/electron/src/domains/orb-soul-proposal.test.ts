import { describe, expect, it } from 'vitest';

import {
	createOrbSoulProposal,
	isOrbSoulProposalOversized,
	ORB_SOUL_PROPOSAL_MAX_BYTES,
	ORB_SOUL_PROPOSAL_META_FILENAME
} from './orb-soul-proposal.js';

function memoryFs(files: Map<string, string | Buffer>) {
	return {
		mkdirSync: () => undefined,
		promises: {
			mkdir: async () => undefined,
			readFile: async (path: string) => {
				const hit = files.get(path);
				if (hit === undefined) throw new Error('missing');
				return hit;
			},
			writeFile: async (path: string, content: string | Buffer) => {
				files.set(path, content);
			},
			readdir: async () => [],
			stat: async () => ({ mtimeMs: Date.now() }),
			rm: async (path: string) => {
				files.delete(path);
			}
		}
	};
}

function proposalHarness(files: Map<string, string | Buffer>, livePath: string) {
	const dataDir = '/home/test/state';
	const orbDir = `${dataDir}/personas/orb`;
	const saved: unknown[] = [];
	const proposal = createOrbSoulProposal({
		fs: memoryFs(files) as never,
		path: {
			join: (...parts: string[]) => parts.join('/'),
			dirname: (value: string) => value.slice(0, value.lastIndexOf('/')),
			extname: () => '.md',
			resolve: (...parts: string[]) => parts.join('/'),
			sep: '/'
		},
		homedir: () => '/home/test',
		environment: { COMETMIND_DATA_DIR: dataDir },
		resolveSystemPromptPath: () => livePath,
		readPersonaSoul: async () => ({ ok: true, content: 'current soul\n' }),
		saveCustomPersona: async (payload: { soulMarkdown?: unknown }) => {
			saved.push(payload);
			return {
				ok: true,
				persona: {
					id: 'orb',
					name: 'Orb',
					avatarPath: '',
					avatarToken: '',
					soulPath: livePath,
					createdAt: 1
				}
			};
		},
		getSettings: () =>
			({ app: { personas: { custom: [{ id: 'orb', name: 'Orb', job: '' }] } } }) as never
	});
	return { proposal, saved, orbDir };
}

describe('orb soul proposal review', () => {
	it('approves a fresh proposal through saveCustomPersona and removes pending files', async () => {
		const files = new Map<string, string | Buffer>();
		const livePath = '/home/test/live.md';
		files.set(livePath, 'current soul\n');
		const { proposal, saved, orbDir } = proposalHarness(files, livePath);
		const { createHash } = await import('node:crypto');
		const hash = createHash('sha256').update('current soul\n').digest('hex');
		files.set(
			`${orbDir}/${ORB_SOUL_PROPOSAL_META_FILENAME}`,
			JSON.stringify({ reason: 'tone', proposed_at: 1, base_hash: hash })
		);
		files.set(`${orbDir}/SOUL.proposed.md`, 'next soul\n');

		const approved = await proposal.approveOrbSoulProposal();
		expect(approved.ok).toBe(true);
		expect(saved[0]).toMatchObject({ soulMarkdown: 'next soul' });
		expect(saved[0]).not.toHaveProperty('job');
		expect(files.has(`${orbDir}/SOUL.proposed.md`)).toBe(false);
	});

	it('restores history without submitting a job edit', async () => {
		const files = new Map<string, string | Buffer>();
		const livePath = '/home/test/live.md';
		files.set(livePath, 'current soul');
		const { proposal, saved, orbDir } = proposalHarness(files, livePath);
		files.set(`${orbDir}/history/old.md`, 'old soul');
		expect((await proposal.restoreOrbSoulHistory('old')).ok).toBe(true);
		expect(saved[0]).toMatchObject({ soulMarkdown: 'old soul' });
		expect(saved[0]).not.toHaveProperty('job');
	});

	it('refuses to approve a stale proposal', async () => {
		const files = new Map<string, string | Buffer>();
		const livePath = '/home/test/live.md';
		files.set(livePath, 'current soul\n');
		const { proposal, saved, orbDir } = proposalHarness(files, livePath);
		files.set(
			`${orbDir}/${ORB_SOUL_PROPOSAL_META_FILENAME}`,
			JSON.stringify({ reason: 'tone', proposed_at: 1, base_hash: 'stale-hash' })
		);
		files.set(`${orbDir}/SOUL.proposed.md`, 'next soul\n');

		const approved = await proposal.approveOrbSoulProposal();
		expect(approved.ok).toBe(false);
		if (!approved.ok) {
			expect(approved.error).toContain('stale');
		}
		expect(saved).toEqual([]);
		expect(files.has(`${orbDir}/SOUL.proposed.md`)).toBe(true);
	});

	it('marks proposals at the byte limit as approvable and larger ones as oversized', async () => {
		const exact = 'a'.repeat(ORB_SOUL_PROPOSAL_MAX_BYTES);
		expect(isOrbSoulProposalOversized(exact)).toBe(false);
		expect(isOrbSoulProposalOversized(`${exact}x`)).toBe(true);

		const files = new Map<string, string | Buffer>();
		const livePath = '/home/test/live.md';
		files.set(livePath, 'current soul\n');
		const { proposal, orbDir } = proposalHarness(files, livePath);
		const { createHash } = await import('node:crypto');
		const hash = createHash('sha256').update('current soul\n').digest('hex');
		const writeProposal = async (body: string) => {
			files.set(
				`${orbDir}/${ORB_SOUL_PROPOSAL_META_FILENAME}`,
				JSON.stringify({ reason: 'big', proposed_at: 1, base_hash: hash })
			);
			files.set(`${orbDir}/SOUL.proposed.md`, body);
		};

		await writeProposal(`${exact}x`);
		const over = await proposal.getOrbSoulProposal();
		expect(over.ok).toBe(true);
		if (!over.ok || !over.hasProposal) throw new Error('expected proposal');
		expect(over.oversized).toBe(true);
		const blocked = await proposal.approveOrbSoulProposal();
		expect(blocked.ok).toBe(false);
		if (blocked.ok) throw new Error('expected failure');
		expect(blocked.error).toContain('size limit');

		await writeProposal(exact);
		const atLimit = await proposal.getOrbSoulProposal();
		expect(atLimit.ok).toBe(true);
		if (!atLimit.ok || !atLimit.hasProposal) throw new Error('expected proposal');
		expect(atLimit.oversized).toBe(false);
		expect(isOrbSoulProposalOversized('a'.repeat(ORB_SOUL_PROPOSAL_MAX_BYTES + 1))).toBe(true);
	});
});
