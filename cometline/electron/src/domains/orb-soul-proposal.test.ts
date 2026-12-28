import { describe, expect, it } from 'vitest';

import { createOrbSoulProposal, ORB_SOUL_PROPOSAL_META_FILENAME } from './orb-soul-proposal.js';

function memoryFs(files: Map<string, string | Buffer>) {
	return {
		mkdirSync: () => undefined,
		watch: () => null,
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

describe('orb soul proposal review', () => {
	it('approves a fresh proposal through saveCustomPersona and removes pending files', async () => {
		const files = new Map<string, string | Buffer>();
		const orbDir = '/home/test/.cometmind/personas/orb';
		const livePath = '/home/test/live.md';
		files.set(livePath, 'current soul\n');
		files.set(
			`${orbDir}/${ORB_SOUL_PROPOSAL_META_FILENAME}`,
			'{"reason":"tone","proposed_at":1,"base_hash":"abc"}'
		);
		files.set(`${orbDir}/SOUL.proposed.md`, 'next soul\n');

		const saved: string[] = [];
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
			resolveSystemPromptPath: () => livePath,
			readPersonaSoul: async () => ({ ok: true, content: 'current soul' }),
			saveCustomPersona: async (payload: { soulMarkdown?: unknown }) => {
				saved.push(String(payload.soulMarkdown ?? ''));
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
			getSettings: () => ({ app: { personas: { custom: [] } } }) as never
		});

		// Patch liveSoulHash through proposal internals by using matching file hash via readFile in getOrbSoulProposal stale path
		const state = await proposal.getOrbSoulProposal();
		expect(state.ok && state.hasProposal ? state.stale : true).toBe(true);

		// Re-seed with real hash from live file
		const { createHash } = await import('node:crypto');
		const hash = createHash('sha256').update('current soul\n').digest('hex');
		files.set(
			`${orbDir}/${ORB_SOUL_PROPOSAL_META_FILENAME}`,
			JSON.stringify({ reason: 'tone', proposed_at: 1, base_hash: hash })
		);
		const fresh = await proposal.getOrbSoulProposal();
		expect(fresh.ok && fresh.hasProposal ? fresh.stale : true).toBe(false);

		const approved = await proposal.approveOrbSoulProposal();
		expect(approved.ok).toBe(true);
		expect(saved).toEqual(['next soul']);
		expect(files.has(`${orbDir}/SOUL.proposed.md`)).toBe(false);
	});
});
