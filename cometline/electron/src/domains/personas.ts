import { randomUUID } from 'node:crypto';
import type { App, BrowserWindow, Tray } from 'electron';

import { ORB_JOB } from '../../../src/lib/personas/builtins.js';
import type { CustomPersona, ProviderSettings } from '../../../src/lib/types.js';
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
import { cometmindDataDir } from './terminal-env.js';

type PersonaFileSystem = Pick<
	typeof import('node:fs'),
	| 'existsSync'
	| 'mkdirSync'
	| 'readFileSync'
	| 'statSync'
	| 'writeFileSync'
	| 'renameSync'
	| 'rmSync'
	| 'promises'
>;
type PersonaPath = Pick<
	typeof import('node:path'),
	'dirname' | 'extname' | 'join' | 'resolve' | 'sep'
>;
type NativeImageService = Pick<typeof import('electron').nativeImage, 'createFromPath'>;

const BUILTIN_PERSONA_IDS = new Set(['orb', 'minako', 'souma']);
const PERSONA_IMAGE_MIME_BY_EXT: Record<string, string> = {
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.webp': 'image/webp'
};

export interface PersonaDependencies {
	fs: PersonaFileSystem;
	path: PersonaPath;
	homedir: () => string;
	environment: Record<string, string | undefined>;
	platform: NodeJS.Platform;
	app: Pick<App, 'getAppPath' | 'isPackaged' | 'dock'>;
	resourcesPath: string;
	nativeImage: NativeImageService;
	runtimeDirectory: string;
	getMainWindow: () => BrowserWindow | null;
	getMiniWindow: () => BrowserWindow | null;
	getTray: () => Tray | null;
	getSettings: () => ProviderSettings;
	writeSettings: (settings: Pick<ProviderSettings, 'app'>) => ProviderSettings;
	broadcastProviderSettingsChanged: (settings: ProviderSettings) => void;
	broadcastPersonaAvatarChanged: (personaId: string) => void;
	now?: () => number;
}

export function normalizePersonaSlug(value: unknown) {
	return String(value || '')
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 48);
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
		...BUILTIN_PERSONA_IDS,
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

export function createPersonas(dependencies: PersonaDependencies) {
	const { app, fs, nativeImage, path } = dependencies;
	const now = dependencies.now ?? Date.now;

	function isBuiltinPersonaId(personaId: unknown) {
		return BUILTIN_PERSONA_IDS.has(String(personaId || ''));
	}

	function expandHomePath(filePath: unknown) {
		const clean = String(filePath || '').trim();
		if (clean === '~') return dependencies.homedir();
		if (clean.startsWith(`~${path.sep}`) || clean.startsWith('~/')) {
			return path.join(dependencies.homedir(), clean.slice(2));
		}
		return clean;
	}

	function getPersonasDir() {
		const directory = path.join(
			cometmindDataDir(dependencies.environment, dependencies.homedir()),
			'personas'
		);
		if (!fs.existsSync(directory)) fs.mkdirSync(directory, { recursive: true });
		return directory;
	}

	function getPersonaDir(id: unknown) {
		const slug = normalizePersonaSlug(id);
		if (!slug) return '';
		const root = getPersonasDir();
		const directory = path.resolve(root, slug);
		if (directory !== root && directory.startsWith(root + path.sep)) return directory;
		return '';
	}

	function builtinSoulFilename(personaId: unknown) {
		if (personaId === 'souma') return 'SOUL_MAN.md';
		if (personaId === 'orb') return 'SOUL_ORB.md';
		return 'SOUL.md';
	}

	function resolveBuiltinSoulPath(personaId: unknown = 'minako') {
		const filename = builtinSoulFilename(personaId);
		if (app.isPackaged) return path.join(dependencies.resourcesPath, filename);
		return path.join(dependencies.runtimeDirectory, '..', filename);
	}

	function normalizeCustomPersonaEntry(value: unknown): CustomPersona | null {
		if (!value || typeof value !== 'object') return null;
		const entry = value as Partial<CustomPersona>;
		const id = normalizePersonaSlug(entry.id);
		const name = String(entry.name || '').trim();
		const soulPath = path.resolve(expandHomePath(entry.soulPath));
		if (!id || !name || !soulPath) return null;
		const avatarPath = String(entry.avatarPath || '').trim()
			? path.resolve(expandHomePath(entry.avatarPath))
			: '';
		const avatarToken = sanitizeAvatarToken(entry.avatarToken);
		return {
			id,
			name,
			avatarPath,
			avatarToken,
			job: typeof entry.job === 'string' ? entry.job : '',
			soulPath,
			createdAt: Number.isFinite(entry.createdAt) ? Number(entry.createdAt) : now()
		};
	}

	function customPersonasFromSettings(settings: unknown) {
		const custom = (settings as ProviderSettings | undefined)?.app?.personas?.custom;
		if (!Array.isArray(custom)) return [];
		return custom
			.map(normalizeCustomPersonaEntry)
			.filter((persona): persona is CustomPersona => Boolean(persona));
	}

	function builtinPersonaLabel(personaId: unknown) {
		if (personaId === 'orb') return 'Orb';
		return personaId === 'souma' ? 'Souma' : 'Minako';
	}

	function personaDisplayName(
		personaId: unknown,
		settings: unknown = dependencies.getSettings()
	) {
		const override = findCustomPersona(settings, personaId);
		if (override?.name) return override.name;
		if (isBuiltinPersonaId(personaId)) return builtinPersonaLabel(personaId);
		return '';
	}

	function findCustomPersona(settings: unknown, personaId: unknown) {
		const id = normalizePersonaSlug(personaId);
		return customPersonasFromSettings(settings).find((persona) => persona.id === id) ?? null;
	}

	function readSavedPersonaId(saved: unknown) {
		const settings = saved as ProviderSettings | undefined;
		const requested = String(settings?.app?.personaId || '').trim();
		if (isBuiltinPersonaId(requested) || findCustomPersona(saved, requested)) return requested;
		return 'orb';
	}

	function resolveNextPersonaId(settings: Partial<ProviderSettings>, current: ProviderSettings) {
		const merged = { app: { ...(current.app ?? {}), ...(settings.app ?? {}) } };
		const requested = String(settings.app?.personaId || '').trim();
		if (isBuiltinPersonaId(requested) || findCustomPersona(merged, requested)) return requested;
		return readSavedPersonaId(current);
	}

	function resolveSystemPromptPath(personaId: unknown = 'minako', settings: unknown = undefined) {
		if (dependencies.environment.COMETMIND_SYSTEM_PROMPT_PATH) {
			return path.resolve(dependencies.environment.COMETMIND_SYSTEM_PROMPT_PATH);
		}
		const customPersona = findCustomPersona(settings, personaId);
		if (customPersona?.soulPath) return path.resolve(expandHomePath(customPersona.soulPath));
		return resolveBuiltinSoulPath(personaId);
	}

	function resolveTrayResourcePath(filename: string) {
		if (app.isPackaged) return path.join(dependencies.resourcesPath, filename);
		return path.join(app.getAppPath(), 'buildResources', filename);
	}

	function loadMacOSTrayImage(baseFilename: string, { template = false } = {}) {
		const imagePath = resolveTrayResourcePath(baseFilename);
		if (!fs.existsSync(imagePath)) return null;
		const image = nativeImage.createFromPath(imagePath);
		if (image.isEmpty()) return null;
		const size = image.getSize();
		const scaleFactors = image.getScaleFactors();
		if (scaleFactors.length === 1 && scaleFactors[0] === 1 && size.width > 18) {
			const resized = image.resize({ width: 16, height: 16, quality: 'best' });
			if (resized.isEmpty()) return null;
			if (template) resized.setTemplateImage(true);
			return resized;
		}
		if (template) image.setTemplateImage(true);
		return image;
	}

	function resolveTrayIconCandidates() {
		if (dependencies.platform === 'darwin') {
			return ['trayIcon.png', 'trayTemplate.png'];
		}
		return ['trayIcon.png', 'icon.png'];
	}

	function resolveTrayIcon() {
		const candidates = resolveTrayIconCandidates();
		for (const filename of candidates) {
			const resourcePath = resolveTrayResourcePath(filename);
			if (!fs.existsSync(resourcePath)) continue;
			if (dependencies.platform === 'darwin') {
				const isTemplateAsset = filename === 'trayTemplate.png';
				const image = loadMacOSTrayImage(filename, { template: isTemplateAsset });
				if (image) {
					if (!app.isPackaged) {
						console.log(
							'[tray] Using',
							resourcePath,
							image.getSize(),
							image.getScaleFactors()
						);
					}
					return image;
				}
				continue;
			}
			const source = nativeImage.createFromPath(resourcePath);
			if (source.isEmpty()) continue;
			return source.resize({ width: 18, height: 18, quality: 'best' });
		}
		const checked = candidates.map((name) => resolveTrayResourcePath(name));
		console.warn('[tray] No tray icon found; checked:', checked.join(', '));
		return null;
	}

	function resolveAppIconPaths() {
		if (app.isPackaged) return [path.join(dependencies.resourcesPath, 'icon.png')];
		return [
			path.join(app.getAppPath(), 'static', 'app_icon.png'),
			path.join(dependencies.runtimeDirectory, '..', 'static', 'app_icon.png'),
			path.join(app.getAppPath(), 'buildResources', 'icon.png'),
			path.join(dependencies.runtimeDirectory, '..', 'buildResources', 'icon.png')
		];
	}

	function getAppIconPath() {
		return resolveAppIconPaths().find((candidate) => fs.existsSync(candidate));
	}

	function getAppIconImage() {
		const iconPath = getAppIconPath();
		if (!iconPath) return null;
		const image = nativeImage.createFromPath(iconPath);
		return image.isEmpty() ? null : image;
	}

	function resolveTrayImageSource() {
		const trayIconPath = resolveTrayResourcePath('trayIcon.png');
		if (fs.existsSync(trayIconPath)) return trayIconPath;
		return resolveTrayIcon();
	}

	function applyProductIcon() {
		const image = getAppIconImage();
		if (!image) {
			console.warn('[icon] No product app icon found');
			return;
		}
		if (dependencies.platform === 'darwin') app.dock?.setIcon(image);
		const mainWindow = dependencies.getMainWindow();
		if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setIcon(image);
		const miniWindow = dependencies.getMiniWindow();
		if (miniWindow && !miniWindow.isDestroyed()) miniWindow.setIcon(image);
		const tray = dependencies.getTray();
		if (!tray) return;
		const trayImageSource = resolveTrayImageSource();
		if (typeof trayImageSource === 'string') {
			tray.setImage(trayImageSource);
			return;
		}
		if (trayImageSource) tray.setImage(trayImageSource);
	}

	async function readPersonaSoul(personaId: unknown): Promise<ReadPersonaSoulResult> {
		const settings = dependencies.getSettings();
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
		const settings = dependencies.getSettings();
		const customPersona = findCustomPersona(settings, id);
		if (!customPersona?.avatarPath) return { ok: false, error: 'Avatar image not found' };
		const avatarPath = path.resolve(expandHomePath(customPersona.avatarPath));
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
		const settings = dependencies.getSettings();
		const customPersonas = customPersonasFromSettings(settings);
		const requestedId = normalizePersonaSlug(payload.id);
		const id = isBuiltinPersonaId(requestedId)
			? requestedId
			: nextCustomPersonaId(payload.id, name, customPersonas, now);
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
			const latest = dependencies.getSettings();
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
				job: job ?? (existing ? (existing.job ?? '') : id === 'orb' ? ORB_JOB : ''),
				soulPath,
				createdAt: existing?.createdAt ?? now()
			};
			const rows = existing
				? custom.map((row) => (row.id === id ? persona : row))
				: [...custom, persona];
			fs.renameSync(soulPath + suffix, soulPath);
			if (decoded) fs.renameSync(imagePath + suffix, imagePath);
			const saved = dependencies.writeSettings({
				app: { ...latest.app, personas: { ...latest.app.personas, custom: rows } }
			});
			dependencies.broadcastProviderSettingsChanged(saved);
			if (payload.avatarDataUrl || payload.avatarToken !== undefined) {
				dependencies.broadcastPersonaAvatarChanged(persona.id);
			}
			return { ok: true, persona };
		} finally {
			fs.rmSync(soulPath + suffix, { force: true });
			if (decoded) fs.rmSync(imagePath + suffix, { force: true });
		}
	}

	async function resetBuiltinPersona(id: unknown): Promise<DeleteCustomPersonaResult> {
		const cleanId = normalizePersonaSlug(id);
		if (!isBuiltinPersonaId(cleanId)) return { ok: false, error: 'Persona is not built in.' };
		const settings = dependencies.getSettings();
		const roster = settings.app.personas;
		const saved = dependencies.writeSettings({
			app: {
				...settings.app,
				personas: {
					...roster,
					custom: (roster?.custom ?? []).filter((row) => row.id !== cleanId)
				}
			}
		});
		dependencies.broadcastProviderSettingsChanged(saved);
		const personaDir = getPersonaDir(cleanId);
		if (personaDir) await fs.promises.rm(personaDir, { recursive: true, force: true });
		dependencies.broadcastPersonaAvatarChanged(cleanId);
		return { ok: true };
	}

	async function deleteCustomPersona(id: unknown): Promise<DeleteCustomPersonaResult> {
		const cleanId = normalizePersonaSlug(id);
		if (!cleanId) return { ok: false, error: 'Invalid persona id.' };
		if (cleanId === 'orb') {
			return { ok: false, error: 'Orb cannot be deleted.' };
		}
		const settings = dependencies.getSettings();
		const roster = settings.app.personas;
		if (!roster?.custom.some((row) => row.id === cleanId))
			return { ok: false, error: 'Persona not found.' };
		const personas = { ...roster, custom: roster.custom.filter((row) => row.id !== cleanId) };
		if (roster.preferences) {
			personas.preferences = { ...roster.preferences };
			delete personas.preferences[cleanId];
		}
		const saved = dependencies.writeSettings({
			app: {
				...settings.app,
				personaId: settings.app.personaId === cleanId ? 'orb' : settings.app.personaId,
				personas
			}
		});
		dependencies.broadcastProviderSettingsChanged(saved);
		const personaDir = getPersonaDir(cleanId);
		if (personaDir) await fs.promises.rm(personaDir, { recursive: true, force: true });
		return { ok: true };
	}

	return {
		applyProductIcon,
		customPersonasFromSettings,
		personaDisplayName,
		deleteCustomPersona,
		getAppIconImage,
		readPersonaAvatar,
		readPersonaSoul,
		resetBuiltinPersona,
		readSavedPersonaId,
		resolveNextPersonaId,
		resolveSystemPromptPath,
		resolveTrayIcon,
		resolveTrayResourcePath,
		saveCustomPersona
	};
}
