import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createPersonaRoster } from '../../../src/lib/personas/roster.js';
import type {
	AppSettings,
	PersonaDiscordGateway,
	ProviderSettings
} from '../../../src/lib/types.js';
import { EVENT_CHANNELS } from '../shared/ipc-channels.js';
import type { DiscordGatewaySettings } from './cometmind-lifecycle.js';
import { MAX_CHANGE_REQUEST_BYTES } from './persona-change-requests.js';
import { createPersonaResolution, normalizePersonaSlug } from './persona-resolution.js';
import { SOUL_PROPOSAL_MAX_BYTES } from './persona-soul-review.js';
import { createPersonas, decodePersonaAvatarDataUrl, nextCustomPersonaId } from './personas.js';
import { createSettingsDomain } from './settings.js';

describe('persona input validation', () => {
	it('normalizes custom IDs into traversal-safe slugs', () => {
		expect(normalizePersonaSlug(' ../My Persona/../../ ')).toBe('my-persona');
		expect(normalizePersonaSlug('...')).toBe('');
		expect(normalizePersonaSlug('a'.repeat(60))).toHaveLength(48);
	});

	it('accepts only PNG, JPEG, and WebP avatar data URLs', () => {
		expect(decodePersonaAvatarDataUrl('data:image/png;base64,YQ==')).toMatchObject({
			ext: '.png',
			buffer: Buffer.from('a')
		});
		expect(decodePersonaAvatarDataUrl('data:image/jpeg;base64,YQ==')).toMatchObject({
			ext: '.jpg'
		});
		expect(decodePersonaAvatarDataUrl('data:image/webp;base64,YQ==')).toMatchObject({
			ext: '.webp'
		});
		expect(decodePersonaAvatarDataUrl('data:image/jpg;base64,YQ==')).toBeNull();
		expect(decodePersonaAvatarDataUrl('data:image/gif;base64,YQ==')).toBeNull();
		expect(decodePersonaAvatarDataUrl('data:image/png;base64,not valid')).toBeNull();
	});

	it('rejects avatars larger than the 20 MB limit', () => {
		const payload = Buffer.alloc(20 * 1024 * 1024 + 1).toString('base64');
		expect(() => decodePersonaAvatarDataUrl(`data:image/png;base64,${payload}`)).toThrow(
			'Avatar image exceeds 20 MB limit'
		);
	});

	it('creates a stable, collision-free ID for an unnamed custom persona', () => {
		expect(nextCustomPersonaId('', 'My Persona', [{ id: 'my-persona' }], () => 1234)).toBe(
			'my-persona-2'
		);
		expect(nextCustomPersonaId('preferred', 'My Persona', [{ id: 'preferred' }])).toBe(
			'preferred'
		);
	});
});

const { job: ORB_JOB, avatarToken: ORB_FACE_TOKEN } = createPersonaRoster().resolveSpace('orb');
const image = 'data:image/png;base64,YQ==';
const draft = { id: 'souma', name: 'Souma', soulMarkdown: 'original' };
const model = { providerId: 'openai', modelId: 'gpt' };
const discord: PersonaDiscordGateway = {
	enabled: true,
	botToken: 'token',
	botTokenEnv: '',
	providerId: '',
	modelId: '',
	allowedUsers: [],
	allowedChannels: [],
	requireMention: true,
	workspacePath: ''
};

let home: string;
let data: string;
let settings: ReturnType<typeof createSettingsDomain>;
let personas: ReturnType<typeof createPersonas>;
let events: { channel: string; payload: unknown }[];
const syncDiscordGateway = vi.fn<(settings: DiscordGatewaySettings) => Promise<void>>();

beforeEach(() => {
	home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cometline-personas-')));
	data = path.join(home, '.cometmind');
	const shipped = path.join(home, 'shipped');
	fs.mkdirSync(shipped);
	fs.writeFileSync(path.join(shipped, 'SOUL.md'), 'minako shipped soul');
	fs.writeFileSync(path.join(shipped, 'SOUL_ORB.md'), 'orb shipped soul');
	fs.writeFileSync(path.join(shipped, 'SOUL_MAN.md'), 'souma shipped soul');
	const homedir = () => home;
	const resolution = createPersonaResolution({
		homedir,
		environment: {},
		builtinSoulDirectory: shipped
	});
	settings = createSettingsDomain({
		fs,
		path,
		homedir,
		environment: {},
		processId: process.pid,
		now: Date.now,
		resolveNextPersonaId: resolution.resolveNextPersonaId,
		resolveSystemPromptPath: resolution.resolveSystemPromptPath,
		getFocusedWindow: () => null,
		showOpenDialog: async () => ({ canceled: true, filePaths: [] })
	});
	settings.initializeProviderSettings();
	events = [];
	syncDiscordGateway.mockReset().mockResolvedValue(undefined);
	personas = createPersonas({
		homedir,
		environment: {},
		resolution,
		settings,
		broadcast: (channel, payload) => events.push({ channel, payload }),
		syncDiscordGateway
	});
});

afterEach(async () => {
	await personas.stop();
	fs.rmSync(home, { recursive: true, force: true });
});

function desktop(): { app: AppSettings; systemPromptPaths: Record<string, string> } {
	return JSON.parse(fs.readFileSync(path.join(data, 'cometline-desktop.json'), 'utf8'));
}
const rows = () => desktop().app.personas.custom;
const row = (id: string) => rows().find((item) => item.id === id);
const prefs = () => desktop().app.personas.preferences ?? {};
const dir = (id: string) => path.join(data, 'personas', id);
const soul = (id: string) => fs.readFileSync(path.join(dir(id), 'SOUL.md'), 'utf8');
const files = (id: string) => (fs.existsSync(dir(id)) ? fs.readdirSync(dir(id)) : []);
const sent = (channel: string) =>
	events.filter((event) => event.channel === channel).map((event) => event.payload);
const broadcasts = () => sent(EVENT_CHANNELS.onProviderSettingsChanged) as ProviderSettings[];
const synced = () => syncDiscordGateway.mock.lastCall?.[0].app.personas.preferences;

function editElsewhere(change: (app: AppSettings) => void) {
	const { app } = settings.readSavedProviderSettings();
	change(app);
	settings.writeProviderSettings({ app });
}

async function content(id: string) {
	const result = await personas.readPersonaSoul(id);
	return result.ok ? result.content : result.error;
}

describe('starter personas', () => {
	it('treats only a profile without desktop settings as fresh', () => {
		expect(settings.isFreshProfile()).toBe(false);
		fs.rmSync(path.join(data, 'cometline-desktop.json'));
		expect(settings.isFreshProfile()).toBe(true);
		fs.writeFileSync(
			path.join(data, 'cometline-settings.json'),
			JSON.stringify({ app: { personaId: 'minako' } })
		);
		expect(settings.isFreshProfile()).toBe(false);
	});

	it('installs Minako and Souma beside Orb and lets the user delete them', async () => {
		await personas.installStarterPersonas();
		expect(createPersonaRoster(rows()).members.map(({ id }) => id)).toEqual([
			'orb',
			'minako',
			'souma'
		]);
		expect(desktop().app.personaId).toBe('orb');
		expect(row('minako')).toMatchObject({ avatarToken: 'f:minako:cobalt', job: '' });
		expect(row('souma')).toMatchObject({ avatarToken: 'f:souma:cobalt', job: '' });
		expect(soul('souma')).toBe('souma shipped soul\n');
		expect(desktop().systemPromptPaths.minako).toBe(path.join(dir('minako'), 'SOUL.md'));

		expect(await personas.deleteCustomPersona('souma')).toEqual({ ok: true });
		expect(settings.isFreshProfile()).toBe(false);
	});

	it('keeps existing rows and skips a missing SOUL', async () => {
		const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
		await personas.saveCustomPersona({ ...draft, name: 'Ren' });
		fs.rmSync(path.join(home, 'shipped', 'SOUL.md'));
		await personas.installStarterPersonas();
		expect(rows().map(({ name }) => name)).toEqual(['Ren']);
		expect(errors).toHaveBeenCalledOnce();
		errors.mockRestore();
	});
});

describe('persona profiles', () => {
	it('writes files, prompt paths and broadcasts without touching other personas', async () => {
		const saved = await personas.saveCustomPersona({
			...draft,
			name: 'Ren',
			avatarDataUrl: image
		});
		expect(saved.ok).toBe(true);
		expect(rows()).toMatchObject([{ id: 'souma', name: 'Ren' }]);
		expect(soul('souma')).toBe('original\n');
		expect(desktop().systemPromptPaths.souma).toBe(path.join(dir('souma'), 'SOUL.md'));
		expect(desktop().app.personaId).toBe('orb');
		expect(await content('orb')).toBe('orb shipped soul');
		expect(await content('minako')).toBe('minako shipped soul');
		expect(await personas.readPersonaAvatar('souma')).toEqual({ ok: true, dataUrl: image });
		expect(broadcasts()).toHaveLength(1);
		expect(broadcasts()[0].app.personas.custom[0].name).toBe('Ren');
		expect(sent(EVENT_CHANNELS.onPersonaAvatarChanged)).toEqual(['souma']);
		expect(personas.listCustomPersonas()).toMatchObject([{ id: 'souma' }]);
	});

	it('preserves other jobs and distinguishes a missing Orb override from a clear', async () => {
		const orb = { ...draft, id: 'orb', name: 'Orb' };
		await personas.saveCustomPersona(orb);
		expect(row('orb')?.job).toBe(ORB_JOB);
		await personas.saveCustomPersona({ ...draft, job: 'one' });
		await personas.saveCustomPersona({ ...orb, job: '', expectedJob: ORB_JOB });
		await personas.saveCustomPersona({ ...orb, soulMarkdown: 'edited' });
		await personas.saveCustomPersona({ ...draft, job: null });
		expect(row('orb')?.job).toBe('');
		expect(row('souma')?.job).toBe('one');
	});

	it('keeps the latest job, active space and preferences when saving an unrelated edit', async () => {
		await personas.saveCustomPersona({ ...draft, job: 'one' });
		const pending = personas.saveCustomPersona({
			...draft,
			name: 'Edited',
			requireExisting: true
		});
		editElsewhere((app) => {
			app.personas.custom[0].job = 'two';
			app.personaId = 'souma';
			app.personas.preferences = { orb: { defaultModel: model } };
		});
		const result = await pending;
		expect(result.ok && result.persona.job).toBe('two');
		expect(desktop().app.personaId).toBe('souma');
		expect(prefs().orb).toEqual({ defaultModel: model });
	});

	it('rejects job conflicts before and during writes without publishing files until confirmed', async () => {
		await personas.saveCustomPersona({ ...draft, job: 'one' });
		const edit = { ...draft, job: '', soulMarkdown: 'changed', avatarDataUrl: image };
		const conflict = { ok: false, error: 'Persona job changed.' };
		expect(await personas.saveCustomPersona({ ...edit, expectedJob: '' })).toEqual(conflict);
		const pending = personas.saveCustomPersona({ ...edit, expectedJob: 'one' });
		editElsewhere((app) => {
			app.personas.custom[0].job = 'two';
		});
		expect(await pending).toEqual(conflict);
		expect(files('souma')).toEqual(['SOUL.md']);
		expect(soul('souma')).toBe('original\n');
		expect(broadcasts()).toHaveLength(1);
		expect(row('souma')?.job).toBe('two');
		expect((await personas.saveCustomPersona(edit)).ok).toBe(true);
		expect(row('souma')?.job).toBe('');
	});

	it('rejects a deleted draft both before and during a save', async () => {
		const edit = { ...draft, requireExisting: true };
		expect((await personas.saveCustomPersona(edit)).ok).toBe(false);
		expect(files('souma')).toEqual([]);
		await personas.saveCustomPersona(draft);
		const pending = personas.saveCustomPersona(edit);
		editElsewhere((app) => {
			app.personas.custom = [];
		});
		expect((await pending).ok).toBe(false);
		expect(rows()).toEqual([]);
	});

	it('rejects invalid avatars before writing SOUL or settings', async () => {
		for (const avatar of [
			{ avatarToken: 'f:orb:calm:fake' },
			{ avatarToken: 'f:missing:wink' },
			{ avatarToken: 'path/to/avatar' },
			{ avatarDataUrl: 'data:image/png;base64,=' },
			{ avatarDataUrl: 'data:image/gif;base64,YQ==' }
		]) {
			const result = await personas.saveCustomPersona({
				name: 'Blob',
				soulMarkdown: 'new',
				...avatar
			});
			expect(result.ok).toBe(false);
		}
		expect(files('blob')).toEqual([]);
		expect(rows()).toHaveLength(0);
		expect(events).toEqual([]);
	});

	it('stores f: as a token and does not read it as a file', async () => {
		const blob = { name: 'Blob', soulMarkdown: 'hello' };
		await personas.saveCustomPersona({ ...blob, avatarToken: 'f:squircle:curious:berry' });
		expect(row('blob')).toMatchObject({
			avatarToken: 'f:squircle:curious:berry',
			avatarPath: ''
		});
		await personas.saveCustomPersona({
			...blob,
			id: 'blob',
			avatarToken: 'f:squircle:curio:berry'
		});
		expect(row('blob')?.avatarToken).toBe('f:squircle:curious:berry');
		expect(await personas.readPersonaAvatar('blob')).toEqual({
			ok: false,
			error: 'Avatar image not found'
		});
	});

	it('resets a built-in to its shipped SOUL and keeps preferences and other jobs', async () => {
		await personas.saveCustomPersona({ ...draft, job: 'one' });
		await personas.saveCustomPersona({ ...draft, id: 'orb', name: 'Orb', job: '' });
		await personas.patchPersonaPreferences({ id: 'orb', changes: { defaultModel: model } });
		expect(await personas.resetBuiltinPersona('orb')).toEqual({ ok: true });
		expect(await content('orb')).toBe('orb shipped soul');
		expect(fs.existsSync(dir('orb'))).toBe(false);
		expect(rows()).toMatchObject([{ id: 'souma', job: 'one' }]);
		expect(prefs().orb?.defaultModel).toEqual(model);
		expect(sent(EVENT_CHANNELS.onPersonaAvatarChanged)).toEqual(['orb']);
	});
});

describe('catalog install and removal', () => {
	it('does not replace a catalog install', async () => {
		const install = { ...draft, installOnly: true };
		await personas.saveCustomPersona(install);
		expect(row('souma')?.job).toBe('');
		await personas.saveCustomPersona({ ...draft, job: 'one', soulMarkdown: 'edited' });
		expect((await personas.saveCustomPersona(install)).ok).toBe(false);
		expect(soul('souma')).toBe('edited\n');
		expect(broadcasts()).toHaveLength(2);
		expect(row('souma')?.job).toBe('one');
	});

	it('publishes only the first of two overlapping catalog installs', async () => {
		const install = { ...draft, installOnly: true };
		const results = await Promise.all([
			personas.saveCustomPersona(install),
			personas.saveCustomPersona({ ...install, soulMarkdown: 'other' })
		]);
		const winners = results.filter((result) => result.ok);
		expect(winners).toHaveLength(1);
		expect(rows()).toHaveLength(1);
		expect(soul('souma')).toBe(results[0].ok ? 'original\n' : 'other\n');
		expect(files('souma')).toEqual(['SOUL.md']);
		expect(broadcasts()).toHaveLength(1);
	});

	it('refuses to delete Orb or a persona that is not installed', async () => {
		await personas.saveCustomPersona({ ...draft, id: 'orb', name: 'Orb' });
		editElsewhere((app) => {
			app.personas.preferences = { souma: {} };
		});
		expect(await personas.deleteCustomPersona('orb')).toEqual({
			ok: false,
			error: 'Orb cannot be deleted.'
		});
		expect(soul('orb')).toBe('original\n');
		expect((await personas.deleteCustomPersona('souma')).ok).toBe(false);
		expect(prefs().souma).toBeDefined();
	});

	it.each(['minako', 'nova'])('deletes %s with its preferences and files', async (id) => {
		await personas.saveCustomPersona({ ...draft, id });
		personas.selectSpace(id);
		await personas.patchPersonaPreferences({ id, changes: { defaultModel: model } });
		await personas.patchPersonaPreferences({ id: 'orb', changes: { defaultModel: model } });
		expect(await personas.deleteCustomPersona(id)).toEqual({ ok: true });
		expect(rows()).toEqual([]);
		expect(Object.keys(prefs())).toEqual(['orb']);
		expect(desktop().app.personaId).toBe('orb');
		expect(fs.existsSync(dir(id))).toBe(false);
		expect(syncDiscordGateway).not.toHaveBeenCalled();
	});
});

describe('persona selection and preferences', () => {
	it('selects a known space and rejects unknown ones', () => {
		expect(personas.selectSpace('minako').app.personaId).toBe('minako');
		expect(desktop().app.personaId).toBe('minako');
		expect(broadcasts()[0].app.personaId).toBe('minako');
		for (const id of ['nobody', '', 7]) {
			expect(() => personas.selectSpace(id)).toThrow('Space no longer exists.');
		}
		expect(broadcasts()).toHaveLength(1);
	});

	it('patches only the given fields and rejects stale expectations', async () => {
		await personas.patchPersonaPreferences({
			id: 'orb',
			changes: { defaultModel: model },
			expected: { defaultModel: null }
		});
		await personas.patchPersonaPreferences({ id: 'orb', changes: { heroComposer: null } });
		expect(prefs().orb).toEqual({ defaultModel: model, modelImported: true });
		await expect(
			personas.patchPersonaPreferences({
				id: 'orb',
				changes: { defaultModel: null },
				expected: { defaultModel: null }
			})
		).rejects.toThrow('Persona preferences changed.');
		await expect(
			personas.patchPersonaPreferences({ id: 'souma', changes: { defaultModel: model } })
		).rejects.toThrow('Space no longer exists.');
		expect(broadcasts()).toHaveLength(2);
		await personas.patchPersonaPreferences({ id: 'orb', changes: { defaultModel: null } });
		expect(prefs().orb).toEqual({ modelImported: true });
		expect(syncDiscordGateway).not.toHaveBeenCalled();
	});

	it('imports a legacy model once and retries an unresolved one', async () => {
		const importKey = 'openai:gpt';
		await expect(
			personas.patchPersonaPreferences({
				id: 'orb',
				importKey: 'other:model',
				changes: { defaultModel: model }
			})
		).rejects.toThrow('Mismatched legacy model.');
		await personas.patchPersonaPreferences({
			id: 'orb',
			importKey,
			changes: { defaultModel: null }
		});
		expect(prefs().orb).toEqual({ modelImported: true, legacyModelId: importKey });
		await personas.patchPersonaPreferences({
			id: 'orb',
			importKey,
			changes: { defaultModel: model }
		});
		expect(prefs().orb).toEqual({ modelImported: true, defaultModel: model });
		await personas.patchPersonaPreferences({
			id: 'orb',
			importKey,
			changes: { defaultModel: model }
		});
		expect(broadcasts()).toHaveLength(2);
	});
});

describe('Discord gateways', () => {
	it('syncs gateways after a Discord change, on startup, on delete and on stop', async () => {
		await personas.saveCustomPersona(draft);
		await personas.patchPersonaPreferences({ id: 'souma', changes: { discord } });
		expect(prefs().souma.discord).toEqual(discord);
		expect(synced()).toEqual({ souma: { discord } });

		syncDiscordGateway.mockClear();
		await personas.syncGateways();
		expect(synced()).toEqual({ souma: { discord } });

		await personas.deleteCustomPersona('souma');
		expect(synced()).toEqual({});

		await personas.patchPersonaPreferences({ id: 'orb', changes: { discord } });
		await personas.stop();
		expect(synced()).toEqual({});
		syncDiscordGateway.mockClear();
		await personas.syncGateways();
		expect(syncDiscordGateway).not.toHaveBeenCalled();
	});

	it('keeps files of a persona recreated while its old gateway stops', async () => {
		await personas.saveCustomPersona(draft);
		await personas.patchPersonaPreferences({ id: 'souma', changes: { discord } });
		syncDiscordGateway.mockImplementationOnce(async () => {
			await personas.saveCustomPersona({ ...draft, soulMarkdown: 'recreated' });
		});
		expect(await personas.deleteCustomPersona('souma')).toEqual({ ok: true });
		expect(row('souma')).toBeDefined();
		expect(soul('souma')).toBe('recreated\n');
	});

	it('keeps the saved preference when gateway sync fails', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		syncDiscordGateway.mockRejectedValueOnce(new Error('boom'));
		const saved = await personas.patchPersonaPreferences({ id: 'orb', changes: { discord } });
		expect(saved.app.personas.preferences?.orb.discord).toEqual(discord);
		log.mockRestore();
	});
});

describe('SOUL review', () => {
	function propose(id: string, text: string, base?: string) {
		const live = fs.readFileSync(desktop().systemPromptPaths[id]);
		fs.mkdirSync(dir(id), { recursive: true });
		fs.writeFileSync(path.join(dir(id), 'SOUL.proposed.md'), `${text}\n`);
		fs.writeFileSync(
			path.join(dir(id), 'SOUL.proposal.json'),
			JSON.stringify({
				reason: 'tone',
				proposed_at: 1,
				base_hash: base ?? createHash('sha256').update(live).digest('hex')
			})
		);
	}
	const kitty = { id: 'kitty', name: 'Kitty', job: 'review', soulMarkdown: 'first' };

	it('approves and restores for Orb, keeping the default face and job', async () => {
		expect(await personas.listSoulReviews()).toEqual([]);
		propose('orb', 'next soul');
		expect(await personas.listSoulReviews()).toMatchObject([
			{
				personaId: 'orb',
				personaName: 'Orb',
				proposal: {
					currentContent: 'orb shipped soul',
					proposedContent: 'next soul',
					stale: false
				}
			}
		]);
		expect((await personas.approveSoulProposal('orb')).ok).toBe(true);
		expect(soul('orb')).toBe('next soul\n');
		expect(row('orb')).toMatchObject({ avatarToken: ORB_FACE_TOKEN, job: ORB_JOB });
		expect(files('orb').sort()).toEqual(['SOUL.md', 'history']);
		expect(sent(EVENT_CHANNELS.onSoulReviewsChanged)).toHaveLength(1);
		const [review] = await personas.listSoulReviews();
		expect(review.proposal).toBeNull();
		expect((await personas.restoreSoulHistory('orb', review.history[0].id)).ok).toBe(true);
		expect(soul('orb')).toBe('orb shipped soul\n');
		expect(row('orb')?.job).toBe(ORB_JOB);
	});

	it.each(['orb', 'kitty'])('keeps the image avatar of %s on approve and restore', async (id) => {
		await personas.saveCustomPersona({ ...kitty, id, avatarDataUrl: image });
		const before = row(id);
		propose(id, 'second');
		expect((await personas.approveSoulProposal(id)).ok).toBe(true);
		expect(soul(id)).toBe('second\n');
		expect(row(id)).toEqual(before);
		const [review] = await personas.listSoulReviews();
		expect((await personas.restoreSoulHistory(id, review.history[0].id)).ok).toBe(true);
		expect(soul(id)).toBe('first\n');
		expect(row(id)).toEqual(before);
		expect(await personas.readPersonaAvatar(id)).toEqual({ ok: true, dataUrl: image });
	});

	it('reviews each persona separately and ignores personas that are not installed', async () => {
		await personas.saveCustomPersona({ ...kitty, avatarToken: 'f:pebble:curious:cobalt' });
		propose('orb', 'orb next');
		propose('kitty', 'kitty next');
		propose('souma', 'uninstalled');
		const reviews = await personas.listSoulReviews();
		expect(reviews.map((review) => review.personaName)).toEqual(['Orb', 'Kitty']);
		expect(await personas.rejectSoulProposal('kitty')).toEqual({ ok: true });
		expect(soul('kitty')).toBe('first\n');
		expect((await personas.listSoulReviews()).map((review) => review.personaId)).toEqual([
			'orb'
		]);
		for (const id of ['souma', '../orb', undefined]) {
			expect((await personas.approveSoulProposal(id)).ok).toBe(false);
		}
		expect((await personas.restoreSoulHistory('orb', '../SOUL')).ok).toBe(false);
	});

	it('applies a proposal once when approved twice at the same time', async () => {
		propose('orb', 'next soul');
		const results = await Promise.all([
			personas.approveSoulProposal('orb'),
			personas.approveSoulProposal('orb')
		]);
		expect(results.map((result) => result.ok)).toEqual([true, false]);
	});

	it('refuses stale and oversized proposals', async () => {
		propose('orb', 'next soul', 'stale-hash');
		expect(await personas.approveSoulProposal('orb')).toMatchObject({
			ok: false,
			error: expect.stringContaining('stale')
		});
		expect(files('orb')).toContain('SOUL.proposed.md');
		const exact = 'a'.repeat(SOUL_PROPOSAL_MAX_BYTES);
		propose('orb', `${exact}x`);
		expect((await personas.listSoulReviews())[0].proposal?.oversized).toBe(true);
		expect(await personas.approveSoulProposal('orb')).toMatchObject({
			ok: false,
			error: expect.stringContaining('size limit')
		});
		expect(rows()).toEqual([]);
		propose('orb', exact);
		expect((await personas.listSoulReviews())[0].proposal?.oversized).toBe(false);
	});
});

describe('change requests from CometMind', () => {
	const fixture = JSON.parse(
		fs.readFileSync(
			fileURLToPath(
				new URL(
					'../../../../cometmind/internal/tools/spaces/testdata/persona_change.json',
					import.meta.url
				)
			),
			'utf8'
		)
	);
	const mailbox = () => path.join(data, 'personas', '.requests');
	let count = 0;

	const submit = (request: unknown) =>
		place((file) => fs.writeFileSync(file, JSON.stringify(request)));

	async function place(create: (file: string) => void) {
		const base = path.join(mailbox(), `r${(count += 1)}`);
		create(`${base}.tmp`);
		fs.renameSync(`${base}.tmp`, `${base}.request.json`);
		const result = `${base}.result.json`;
		await vi.waitFor(() => expect(fs.existsSync(result)).toBe(true), { timeout: 5000 });
		return JSON.parse(fs.readFileSync(result, 'utf8'));
	}

	it('creates and edits through the same rules and keeps prompt paths current', async () => {
		personas.acceptChangeRequests();
		expect(fs.readFileSync(path.join(mailbox(), 'desktop.pid'), 'utf8')).toBe(
			String(process.pid)
		);
		expect(await submit(fixture.request)).toEqual(fixture.saved);
		expect(soul('kitty')).toBe('first\n');
		expect(desktop().systemPromptPaths.kitty).toBe(path.join(dir('kitty'), 'SOUL.md'));
		expect(broadcasts()).toHaveLength(1);

		await personas.saveCustomPersona({
			id: 'kitty',
			name: 'Kitty',
			soulMarkdown: 'first',
			avatarDataUrl: image
		});
		const edit = { id: 'kitty', name: 'Kat', soul_markdown: 'second' };
		expect(await submit(edit)).toMatchObject({
			persona: { name: 'Kat', job: 'merge a green PR' }
		});
		expect(await submit({ ...edit, job: '' })).toMatchObject({ persona: { job: '' } });
		expect(rows()).toHaveLength(1);
		expect(row('kitty')?.avatarPath).toBe(path.join(dir('kitty'), 'avatar.png'));
	});

	it('discards leftover requests on startup', async () => {
		fs.mkdirSync(mailbox(), { recursive: true });
		fs.writeFileSync(path.join(mailbox(), 'old.request.json'), JSON.stringify(fixture.request));
		fs.writeFileSync(path.join(mailbox(), 'older.result.json'), '{}');
		personas.acceptChangeRequests();
		expect(fs.readdirSync(mailbox())).toEqual(['desktop.pid']);
		expect(await submit({ ...fixture.request, id: 'fresh' })).toMatchObject({ ok: true });
		expect(rows().map((item) => item.id)).toEqual(['fresh']);
	});

	it('refuses a symlinked mailbox and leaves its target alone', () => {
		const target = path.join(home, 'elsewhere');
		fs.mkdirSync(target);
		fs.writeFileSync(path.join(target, 'keep'), 'keep');
		fs.mkdirSync(path.dirname(mailbox()), { recursive: true });
		fs.symlinkSync(target, mailbox());
		expect(() => personas.acceptChangeRequests()).toThrow('must be a real directory');
		expect(fs.readdirSync(target)).toEqual(['keep']);
	});

	it('rejects oversized and irregular request files', async () => {
		personas.acceptChangeRequests();
		expect(
			await submit({
				...fixture.request,
				soul_markdown: 'a'.repeat(MAX_CHANGE_REQUEST_BYTES)
			})
		).toEqual({ ok: false, error: 'Persona change request exceeds the 1 MiB limit.' });
		const outside = path.join(home, 'outside.json');
		fs.writeFileSync(outside, JSON.stringify(fixture.request));
		const invalid = { ok: false, error: 'Invalid persona change request.' };
		expect(await place((file) => fs.symlinkSync(outside, file))).toEqual(invalid);
		expect(await place((file) => fs.mkdirSync(file))).toEqual(invalid);
		expect(rows()).toEqual([]);
		expect(fs.existsSync(outside)).toBe(true);
		expect(await submit(fixture.request)).toEqual(fixture.saved);
	});

	it('reports rejected requests and stops accepting on shutdown', async () => {
		personas.acceptChangeRequests();
		expect(await submit({ ...fixture.request, name: ' ' })).toEqual(fixture.rejected);
		expect(await submit({ ...fixture.request, id: 'Orb' })).toEqual({
			ok: false,
			error: 'orb cannot be edited'
		});
		expect(await submit({ ...fixture.request, avatarPath: '/x' })).toMatchObject({
			ok: false
		});
		expect(rows()).toEqual([]);
		await personas.stop();
		expect(fs.existsSync(path.join(mailbox(), 'desktop.pid'))).toBe(false);
	});
});
