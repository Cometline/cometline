import { afterEach, describe, expect, it, vi } from 'vitest';
import { deletePersona, listSoulHistories, patchPersonaPreferences, savePersona } from './personas';

function reply(response: () => Response) {
	const requests: Request[] = [];
	vi.stubGlobal('fetch', async (request: Request) => {
		requests.push(request);
		return response();
	});
	return requests;
}

afterEach(() => vi.unstubAllGlobals());

const persona = {
	id: 'nova',
	name: 'Nova',
	job: '',
	avatar_token: '✦',
	avatar_revision: '',
	can_delete: true,
	can_reset: false,
	can_install: false,
	saved: true,
	created_at: 3
};

describe('persona client', () => {
	it('maps a save in both directions', async () => {
		const requests = reply(() => Response.json(persona));
		const saved = await savePersona({
			name: 'Nova',
			soulMarkdown: 'soul',
			job: '',
			expectedJob: 'old',
			requireExisting: true
		});
		expect(await requests[0]!.json()).toEqual({
			name: 'Nova',
			soul: 'soul',
			job: '',
			expected_job: 'old',
			require_existing: true
		});
		expect(saved).toMatchObject({ id: 'nova', avatarToken: '✦', canDelete: true, saved: true });
	});

	it('keeps cleared and absent preference fields apart', async () => {
		const discord = {
			enabled: true,
			bot_token: '__REDACTED__',
			bot_token_env: '',
			provider_id: 'p',
			model_id: 'm',
			allowed_users: ['1'],
			allowed_channels: [],
			require_mention: true,
			workspace_path: '/w'
		};
		const requests = reply(() =>
			Response.json({
				revision: 2,
				default_id: 'orb',
				members: [persona],
				spaces: [persona],
				preferences: {
					nova: {
						discord,
						glow: { preset_id: 'blue', glow_color: '#000', ring_color: '#fff' },
						model_imported: true
					}
				}
			})
		);
		const roster = await patchPersonaPreferences(
			'nova',
			{ defaultModel: null },
			{ expected: { defaultModel: { providerId: 'p', modelId: 'm' } } }
		);
		expect(requests[0]!.method).toBe('PATCH');
		expect(await requests[0]!.json()).toEqual({
			changes: { default_model: null },
			expected: { default_model: { provider_id: 'p', model_id: 'm' } }
		});
		const prefs = roster.preferences!.nova!;
		expect(prefs.heroComposer).toEqual({
			presetId: 'blue',
			glowColor: '#000',
			ringColor: '#fff'
		});
		await patchPersonaPreferences('nova', { discord: prefs.discord! });
		expect(await requests[1]!.json()).toEqual({ changes: { discord } });
	});

	it('maps SOUL history and accepts empty replies', async () => {
		reply(() =>
			Response.json({
				histories: [
					{
						persona_id: 'orb',
						persona_name: 'Orb',
						history: [{ id: 'h', created_at: 1, proposed: true }]
					}
				]
			})
		);
		expect(await listSoulHistories()).toEqual([
			{
				personaId: 'orb',
				personaName: 'Orb',
				history: [{ id: 'h', createdAt: 1, proposed: true }]
			}
		]);
		reply(() => new Response(null, { status: 204 }));
		await expect(deletePersona('nova')).resolves.toBeUndefined();
	});

	it('surfaces the server message', async () => {
		reply(() =>
			Response.json(
				{ error: { code: 'persona_conflict', message: 'Persona job changed.' } },
				{ status: 409 }
			)
		);
		await expect(deletePersona('nova')).rejects.toMatchObject({
			status: 409,
			code: 'persona_conflict',
			message: 'Persona job changed.'
		});
		vi.stubGlobal('fetch', async () => {
			throw new TypeError('offline');
		});
		await expect(deletePersona('nova')).rejects.toThrow('offline');
	});
});
