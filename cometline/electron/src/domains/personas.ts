import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
	createPersonaRoster,
	DEFAULT_PERSONA_ID,
	isBuiltinPersonaId
} from '../../../src/lib/personas/roster.js';
import type { AppSettings, CustomPersona, ProviderSettings } from '../../../src/lib/types.js';
import {
	PERSONA_AVATAR_MAX_BYTES,
	sanitizeAvatarToken,
	validAvatarToken
} from '../../../src/lib/personas/face-token.js';
import type {
	DeleteCustomPersonaResult,
	ReadPersonaAvatarResult,
	ReadPersonaSoulResult,
	SaveCustomPersonaResult
} from '../shared/api.js';
import { EVENT_CHANNELS, type EventChannel } from '../shared/ipc-channels.js';
import type { CometMindLifecycle } from './cometmind-lifecycle.js';
import { createChangeRequestInbox } from './persona-change-requests.js';
import { applyPreferencePatch } from './persona-preferences.js';
import { normalizePersonaSlug, type PersonaResolution } from './persona-resolution.js';
import { createSoulReview } from './persona-soul-review.js';
import { cometmindDataDir } from './terminal-env.js';

const PERSONA_IMAGE_MIME_BY_EXT: Record<string, string> = {
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.webp': 'image/webp'
};

export interface PersonaDependencies {
	homedir: () => string;
	environment: Record<string, string | undefined>;
	resolution: PersonaResolution;
	settings: {
		readProviderSettings: () => ProviderSettings;
		readSavedProviderSettings: () => ProviderSettings;
		writeProviderSettings: (settings: Pick<ProviderSettings, 'app'>) => ProviderSettings;
	};
	broadcast: (channel: EventChannel, ...payload: unknown[]) => void;
	syncDiscordGateway: CometMindLifecycle['syncDiscordGateway'];
}

export function decodePersonaAvatarDataUrl(dataUrl: unknown) {
	if (typeof dataUrl !== 'string') return null;
	const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/);
	if (!match) return null;
	const ext = match[1] === 'image/jpeg' ? '.jpg' : match[1] === 'image/webp' ? '.webp' : '.png';
	if (match[2].length > Math.ceil(PERSONA_AVATAR_MAX_BYTES / 3) * 4) {
		throw new Error('Avatar image exceeds 20 MB limit');
	}
	const buffer = Buffer.from(match[2], 'base64');
	if (buffer.length > PERSONA_AVATAR_MAX_BYTES) {
		throw new Error('Avatar image exceeds 20 MB limit');
	}
	if (!buffer.length || buffer.toString('base64') !== match[2]) return null;
	return { ext, buffer };
}

export function nextCustomPersonaId(
	requestedId: unknown,
	name: unknown,
	existingPersonas: Pick<CustomPersona, 'id'>[],
	now: () => number = Date.now
) {
	const existing = new Set([
		...createPersonaRoster().spaces.map((persona) => persona.id),
		...existingPersonas.map((persona) => persona.id)
	]);
	const base = normalizePersonaSlug(requestedId) || normalizePersonaSlug(name) || 'persona';
	if (requestedId || !existing.has(base)) return base;
	for (let i = 2; i < 1000; i += 1) {
		const candidate = `${base}-${i}`;
		if (!existing.has(candidate)) return candidate;
	}
	return `${base}-${now()}`;
}

/** The only writer of persona state. Every write broadcasts and keeps gateways in step. */
export function createPersonas(dependencies: PersonaDependencies) {
	const { broadcast, settings: store } = dependencies;
	const {
		customPersonasFromSettings,
		findCustomPersona,
		resolveBuiltinSoulPath,
		resolveSystemPromptPath
	} = dependencies.resolution;
	const read = () => store.readProviderSettings();
	const personasRoot = path.resolve(
		cometmindDataDir(dependencies.environment, dependencies.homedir()),
		'personas'
	);
	let stopped = false;

	function commit(app: AppSettings) {
		store.writeProviderSettings({ app });
		const saved = read();
		broadcast(EVENT_CHANNELS.onProviderSettingsChanged, saved);
		return saved;
	}

	function avatarChanged(personaId: string) {
		broadcast(EVENT_CHANNELS.onPersonaAvatarChanged, personaId);
	}

	function soulReviewsChanged() {
		broadcast(EVENT_CHANNELS.onSoulReviewsChanged);
	}

	async function syncGateways() {
		if (stopped) return;
		try {
			await dependencies.syncDiscordGateway(read());
		} catch (error) {
			console.error('Could not sync Discord gateways:', error);
		}
	}

	function getPersonaDir(id: unknown) {
		const slug = normalizePersonaSlug(id);
		if (!slug) return '';
		if (!fs.existsSync(personasRoot)) fs.mkdirSync(personasRoot, { recursive: true });
		return path.join(personasRoot, slug);
	}

	async function readPersonaSoul(personaId: unknown): Promise<ReadPersonaSoulResult> {
		const settings = read();
		const customPersona = findCustomPersona(settings, personaId);
		const soulPath = customPersona?.soulPath ?? resolveBuiltinSoulPath(personaId);
		try {
			const stat = await fs.promises.stat(soulPath);
			if (!stat.isFile()) return { ok: false, error: 'SOUL file is not a file' };
			const content = await fs.promises.readFile(soulPath, 'utf8');
			return { ok: true, content };
		} catch {
			return { ok: false, error: 'SOUL file not found' };
		}
	}

	async function readPersonaAvatar(id: unknown): Promise<ReadPersonaAvatarResult> {
		const settings = read();
		const customPersona = findCustomPersona(settings, id);
		if (!customPersona?.avatarPath) return { ok: false, error: 'Avatar image not found' };
		const { avatarPath } = customPersona;
		let stat;
		try {
			stat = await fs.promises.stat(avatarPath);
		} catch {
			return { ok: false, error: 'Avatar image not found' };
		}
		if (!stat.isFile()) return { ok: false, error: 'Avatar image is not a file' };
		if (stat.size > PERSONA_AVATAR_MAX_BYTES) {
			return { ok: false, error: 'Avatar image exceeds 20 MB limit' };
		}
		const ext = path.extname(avatarPath).toLowerCase();
		const mimeType = PERSONA_IMAGE_MIME_BY_EXT[ext];
		if (!mimeType) return { ok: false, error: 'Unsupported avatar image type' };
		const buffer = await fs.promises.readFile(avatarPath);
		return { ok: true, dataUrl: `data:${mimeType};base64,${buffer.toString('base64')}` };
	}

	async function saveCustomPersona(
		payload: {
			id?: unknown;
			name?: unknown;
			soulMarkdown?: unknown;
			avatarDataUrl?: unknown;
			avatarToken?: unknown;
			job?: unknown;
			expectedJob?: unknown;
			installOnly?: boolean;
			requireExisting?: boolean;
		} = {}
	): Promise<SaveCustomPersonaResult> {
		const name = String(payload.name || '').trim();
		const soulMarkdown = String(payload.soulMarkdown || '').trim();
		if (!name) return { ok: false, error: 'Persona name is required.' };
		if (!soulMarkdown) return { ok: false, error: 'SOUL.md content is required.' };
		const incomingToken =
			payload.avatarToken === undefined
				? undefined
				: sanitizeAvatarToken(payload.avatarToken);
		if (payload.avatarToken !== undefined && !validAvatarToken(payload.avatarToken)) {
			return { ok: false, error: 'Invalid avatar token.' };
		}
		let decoded: ReturnType<typeof decodePersonaAvatarDataUrl> = null;
		if (payload.avatarDataUrl !== undefined) {
			if (payload.avatarToken) return { ok: false, error: 'Choose one avatar type.' };
			try {
				decoded = decodePersonaAvatarDataUrl(payload.avatarDataUrl);
			} catch (error) {
				return {
					ok: false,
					error: error instanceof Error ? error.message : 'Invalid avatar image.'
				};
			}
			if (!decoded) return { ok: false, error: 'Avatar image must be PNG, JPEG, or WebP.' };
		}
		const settings = read();
		const customPersonas = customPersonasFromSettings(settings);
		const requestedId = normalizePersonaSlug(payload.id);
		const id = isBuiltinPersonaId(requestedId)
			? requestedId
			: nextCustomPersonaId(payload.id, name, customPersonas);
		const original = customPersonas.find((row) => row.id === id);
		const job = typeof payload.job === 'string' ? payload.job.trim() : undefined;
		function checkTarget(row: CustomPersona | undefined) {
			if ((payload.requireExisting || original) && !row) return 'Persona not found.';
			if (row && (payload.installOnly || (!original && !requestedId)))
				return 'Persona already installed.';
			if (
				job !== undefined &&
				payload.expectedJob !== undefined &&
				payload.expectedJob !== (row?.job ?? '')
			) {
				return 'Persona job changed.';
			}
		}
		const error = checkTarget(original);
		if (error) return { ok: false, error };
		const personaDir = getPersonaDir(id);
		if (!personaDir) return { ok: false, error: 'Invalid persona id.' };
		await fs.promises.mkdir(personaDir, { recursive: true });

		// Stage beside the live files. A stale editor must not publish even a SOUL change.
		const soulPath = path.join(personaDir, 'SOUL.md');
		const imagePath = decoded ? path.join(personaDir, `avatar${decoded.ext}`) : '';
		const suffix = `.${randomUUID()}.tmp`;
		try {
			await fs.promises.writeFile(soulPath + suffix, `${soulMarkdown}\n`, { mode: 0o600 });
			if (decoded)
				await fs.promises.writeFile(imagePath + suffix, decoded.buffer, { mode: 0o600 });

			// No await between the final read, conflict check and settings write.
			const latest = read();
			const custom = latest.app.personas?.custom ?? [];
			const existing = custom.find((row) => row.id === id);
			const conflict = checkTarget(existing);
			if (conflict) return { ok: false, error: conflict };
			const avatarToken = decoded ? '' : (incomingToken ?? existing?.avatarToken ?? '');
			const persona: CustomPersona = {
				id,
				name,
				avatarPath: imagePath || (avatarToken ? '' : (existing?.avatarPath ?? '')),
				avatarToken,
				job:
					job ?? createPersonaRoster(existing ? [existing] : []).findSpace(id)?.job ?? '',
				soulPath,
				createdAt: existing?.createdAt ?? Date.now()
			};
			const rows = existing
				? custom.map((row) => (row.id === id ? persona : row))
				: [...custom, persona];
			fs.renameSync(soulPath + suffix, soulPath);
			if (decoded) fs.renameSync(imagePath + suffix, imagePath);
			commit({ ...latest.app, personas: { ...latest.app.personas, custom: rows } });
			if (payload.avatarDataUrl || payload.avatarToken !== undefined) {
				avatarChanged(persona.id);
			}
			return { ok: true, persona };
		} finally {
			fs.rmSync(soulPath + suffix, { force: true });
			if (decoded) fs.rmSync(imagePath + suffix, { force: true });
		}
	}

	/** Installs the shipped companions once, on a new profile. Later deletions stick. */
	async function installStarterPersonas() {
		const roster = createPersonaRoster(read().app.personas.custom);
		for (const { id, name, avatarToken, canInstall } of roster.spaces) {
			if (!canInstall) continue;
			const soul = await readPersonaSoul(id);
			const result = soul.ok
				? await saveCustomPersona({
						id,
						name,
						avatarToken,
						soulMarkdown: soul.content,
						installOnly: true
					})
				: soul;
			if (!result.ok) console.error(`Could not install persona ${id}:`, result.error);
		}
	}

	async function resetBuiltinPersona(id: unknown): Promise<DeleteCustomPersonaResult> {
		const cleanId = normalizePersonaSlug(id);
		if (!isBuiltinPersonaId(cleanId)) return { ok: false, error: 'Persona is not built in.' };
		const settings = read();
		const roster = settings.app.personas;
		commit({
			...settings.app,
			personas: {
				...roster,
				custom: (roster?.custom ?? []).filter((row) => row.id !== cleanId)
			}
		});
		const personaDir = getPersonaDir(cleanId);
		if (personaDir) await fs.promises.rm(personaDir, { recursive: true, force: true });
		avatarChanged(cleanId);
		soulReviewsChanged();
		return { ok: true };
	}

	async function deleteCustomPersona(id: unknown): Promise<DeleteCustomPersonaResult> {
		const cleanId = normalizePersonaSlug(id);
		if (!cleanId) return { ok: false, error: 'Invalid persona id.' };
		const settings = read();
		const roster = settings.app.personas;
		const member = createPersonaRoster(roster?.custom).findMember(cleanId);
		if (!member) return { ok: false, error: 'Persona not found.' };
		if (!member.canDelete) {
			return { ok: false, error: 'Orb cannot be deleted.' };
		}
		const personas = { ...roster, custom: roster.custom.filter((row) => row.id !== cleanId) };
		if (roster.preferences) {
			personas.preferences = { ...roster.preferences };
			delete personas.preferences[cleanId];
		}
		commit({
			...settings.app,
			personaId:
				settings.app.personaId === cleanId ? DEFAULT_PERSONA_ID : settings.app.personaId,
			personas
		});
		// Remove before yielding so a persona recreated under this id keeps its files.
		fs.rmSync(getPersonaDir(cleanId), { recursive: true, force: true });
		soulReviewsChanged();
		if (roster.preferences?.[cleanId]?.discord) await syncGateways();
		return { ok: true };
	}

	async function patchPersonaPreferences(payload: unknown) {
		const patched = applyPreferencePatch(store.readSavedProviderSettings().app, payload);
		if (!patched) return read();
		const saved = commit(patched.app);
		if (!patched.touchesDiscord) return saved;
		await syncGateways();
		return read();
	}

	function selectSpace(id: unknown) {
		const { app } = store.readSavedProviderSettings();
		if (
			typeof id !== 'string' ||
			!id ||
			!createPersonaRoster(app.personas.custom).findSpace(id)
		) {
			throw new Error('Space no longer exists.');
		}
		// Only change the foreground preference. Active runs keep their own persona.
		return commit({ ...app, personaId: id });
	}

	const review = createSoulReview({
		targets: () => {
			const settings = read();
			return createPersonaRoster(settings.app.personas.custom).members.map(
				({ id, name }) => ({
					id,
					name,
					directory: getPersonaDir(id),
					livePath: resolveSystemPromptPath(id, settings)
				})
			);
		},
		readSoul: readPersonaSoul,
		replaceSoul: async (id, soulMarkdown) => {
			const member = createPersonaRoster(read().app.personas.custom).findMember(id);
			if (!member) return { ok: false, error: 'Persona not found.' };
			const { saved, canDelete } = member;
			// A permanent member stores its default face; others keep what they have.
			const bare = !canDelete && !saved?.avatarToken && !saved?.avatarPath;
			return saveCustomPersona({
				id,
				name: member.name,
				soulMarkdown,
				requireExisting: canDelete,
				...(bare ? { avatarToken: member.avatarToken } : {})
			});
		},
		changed: soulReviewsChanged
	});

	const inbox = createChangeRequestInbox(
		path.join(personasRoot, '.requests'),
		async (request) => {
			const id = normalizePersonaSlug(request.id);
			if (!id) return { ok: false, error: 'Invalid persona id.' };
			if (createPersonaRoster().findMember(id)?.canDelete === false)
				return { ok: false, error: `${id} cannot be edited` };
			return saveCustomPersona({ ...request, id });
		}
	);

	return {
		listCustomPersonas: () => customPersonasFromSettings(read()),
		deleteCustomPersona,
		installStarterPersonas,
		readPersonaAvatar,
		readPersonaSoul,
		resetBuiltinPersona,
		saveCustomPersona,
		patchPersonaPreferences,
		selectSpace,
		...review,
		/** Accept change requests from CometMind. Call before the sidecar starts. */
		acceptChangeRequests: () => inbox.start(),
		/** Run the Discord gateways enabled in the current settings. */
		syncGateways,
		async stop() {
			stopped = true;
			inbox.stop();
			await dependencies.syncDiscordGateway({ app: { personas: { preferences: {} } } });
		}
	};
}
