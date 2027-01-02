import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { commitSettingsFiles, readSettingsFile } from './settings-files.js';
import {
	normalizeProviders,
	normalizeSettings,
	parseAndNormalizeSettings,
	validateSettings
} from '../../../src/lib/features/settings/schema.js';
import { createPersonaRoster } from '../../../src/lib/personas/roster.js';
import type { ProviderSettings } from '../../../src/lib/types.js';
import type {
	ComposerHistoryEntry,
	ComposerHistoryResult,
	MiniWindowState
} from '../shared/api.js';
import {
	applyProviderEnvironmentOverrides,
	listRecentWorkspacePathValues,
	mergeSettingsDocuments,
	miniWindowStateFromSettings,
	providerEnvironmentOverrides,
	pruneWorkspaceStoreValues,
	rememberWorkspacePathValue,
	selectDefaultProviderAndModel,
	splitSettingsDocument,
	withMiniWindowState,
	type WorkspaceStore
} from './settings-domain.js';

type JsonRecord = Record<string, unknown>;
type SettingsFileSystem = Pick<
	typeof import('node:fs'),
	| 'appendFileSync'
	| 'chmodSync'
	| 'existsSync'
	| 'lstatSync'
	| 'linkSync'
	| 'unlinkSync'
	| 'mkdirSync'
	| 'readFileSync'
	| 'renameSync'
	| 'statSync'
	| 'writeFileSync'
>;
type PathService = Pick<typeof import('node:path'), 'join' | 'resolve'>;

interface WorkspaceDialogResult {
	canceled: boolean;
	filePaths: string[];
}

interface WorkspaceDialogOptions {
	properties: ['openDirectory', 'createDirectory'];
	buttonLabel: string;
	title: string;
}

export interface SettingsDomainDependencies {
	fs: SettingsFileSystem;
	path: PathService;
	homedir: () => string;
	environment: Record<string, string | undefined>;
	processId: number;
	now: () => number;
	resolveNextPersonaId: (
		settings: Partial<ProviderSettings>,
		current: ProviderSettings
	) => string;
	resolveSystemPromptPath: (personaId: string, settings?: unknown) => string;
	getFocusedWindow: () => unknown;
	showOpenDialog: (
		window: unknown,
		options: WorkspaceDialogOptions
	) => Promise<WorkspaceDialogResult>;
}

const COMPOSER_HISTORY_MAX_ENTRIES = 2000;

// The shared normalizer accepts incomplete older profiles, but also defaults
// malformed containers and filters invalid rows. Check the source before it runs.
const object = z.record(z.unknown());
const legacyHero = z.object({
	presetId: z.string().optional(),
	glowColor: z.string().optional(),
	ringColor: z.string().optional(),
	customPreset: object.optional()
});
const storedDocument = z.object({
	providers: z
		.array(
			z.object({
				id: z.string().trim().min(1),
				apiKey: z.string().optional(),
				enabled: z.boolean().optional(),
				baseURL: z.string().optional(),
				selectedModel: z.string().optional(),
				models: z.array(z.string()).optional(),
				enabledModels: z.array(z.string()).optional()
			})
		)
		.optional(),
	cometmind: object.optional(),
	shortcuts: object.optional(),
	appearance: z
		.object({
			heroComposer: legacyHero.optional(),
			heroComposerByPersona: z.record(legacyHero).optional()
		})
		.optional(),
	app: z
		.object({
			personaId: z.string().optional(),
			personas: z
				.object({
					custom: z
						.array(
							z.object({
								id: z.string().min(1),
								job: z.string().optional(),
								avatarPath: z.string().optional(),
								avatarToken: z.string().optional(),
								createdAt: z.number().optional(),
								name: z.string().trim().min(1),
								soulPath: z.string().min(1)
							})
						)
						.optional(),
					preferences: z.record(object).optional()
				})
				.optional()
		})
		.optional()
});

function assertRoster(source: { id: string; job?: string }[], settings: ProviderSettings) {
	const actual = settings.app.personas?.custom ?? [];
	if (
		actual.length !== source.length ||
		new Set(source.map((row) => row.id)).size !== source.length ||
		source.some(
			({ id, job }, i) => actual[i].id !== id || (job !== undefined && job !== actual[i].job)
		)
	)
		throw new Error('Settings persona roster or job mismatch');
}

function validateSource(data: JsonRecord) {
	const result = storedDocument.safeParse(data);
	if (!result.success)
		throw new Error(
			'Invalid stored settings: ' +
				result.error.issues.map((issue) => issue.path.join('.')).join(', ')
		);
	return result.data;
}

function withoutLegacyAppearance(value: unknown) {
	const appearance = { ...(value as JsonRecord) };
	delete appearance.heroComposerByPersona;
	delete appearance.heroComposer;
	return appearance;
}

export function createSettingsDomain(dependencies: SettingsDomainDependencies) {
	const { fs, path } = dependencies;
	const cometMindDirectory = () => {
		const directory = path.join(dependencies.homedir(), '.cometmind');
		if (!fs.existsSync(directory)) fs.mkdirSync(directory, { recursive: true });
		return directory;
	};
	const settingsPath = () => path.join(cometMindDirectory(), 'cometline-settings.json');
	const desktopSettingsPath = () => path.join(cometMindDirectory(), 'cometline-desktop.json');
	const composerHistoryPath = () => path.join(cometMindDirectory(), 'composer-history.jsonl');
	const workspaceStoragePath = () => path.join(cometMindDirectory(), 'cometline-workspace.json');

	function workspacePathExists(candidate: string) {
		const clean = String(candidate || '').trim();
		if (!clean) return false;
		try {
			return fs.existsSync(clean) && fs.statSync(clean).isDirectory();
		} catch {
			return false;
		}
	}

	function writeWorkspaceStore(store: WorkspaceStore) {
		fs.writeFileSync(workspaceStoragePath(), JSON.stringify(store, null, 2));
		fs.chmodSync(workspaceStoragePath(), 0o600);
	}

	function readWorkspaceStore(): WorkspaceStore {
		try {
			const parsed = JSON.parse(
				fs.readFileSync(workspaceStoragePath(), 'utf8')
			) as JsonRecord;
			return {
				workspacePath: String(parsed?.workspacePath || '').trim(),
				recentPaths: Array.isArray(parsed?.recentPaths)
					? parsed.recentPaths.map((item) => String(item || '').trim()).filter(Boolean)
					: []
			};
		} catch {
			return { workspacePath: '', recentPaths: [] };
		}
	}

	function pruneWorkspaceStore() {
		const result = pruneWorkspaceStoreValues(readWorkspaceStore(), workspacePathExists);
		if (result.changed) writeWorkspaceStore(result.store);
		return { removedRecent: result.removedRecent, clearedCurrent: result.clearedCurrent };
	}

	function readStoredWorkspacePath() {
		pruneWorkspaceStore();
		const { workspacePath } = readWorkspaceStore();
		if (workspacePath && workspacePathExists(workspacePath)) return path.resolve(workspacePath);
		return '';
	}

	function rememberWorkspacePath(workspacePath: string) {
		const next = rememberWorkspacePathValue(readWorkspaceStore(), workspacePath, path.resolve);
		writeWorkspaceStore(next);
		return next.workspacePath;
	}

	function writeStoredWorkspacePath(workspacePath: string) {
		return rememberWorkspacePath(workspacePath);
	}

	function listRecentWorkspacePaths() {
		pruneWorkspaceStore();
		return listRecentWorkspacePathValues(
			readWorkspaceStore(),
			workspacePathExists,
			path.resolve
		);
	}

	function removeRecentWorkspacePath(workspacePath: string) {
		const clean = String(workspacePath || '').trim();
		if (!clean) return { removed: false };
		const target = path.resolve(clean);
		const store = readWorkspaceStore();
		const recentPaths = store.recentPaths.filter((item) => path.resolve(item) !== target);
		if (recentPaths.length === store.recentPaths.length) return { removed: false };
		writeWorkspaceStore({ workspacePath: store.workspacePath, recentPaths });
		return { removed: true };
	}

	function filterExistingWorkspacePaths(paths: unknown[]) {
		const seen = new Set<string>();
		const out: string[] = [];
		for (const candidate of paths) {
			const clean = String(candidate || '').trim();
			if (!clean || !workspacePathExists(clean)) continue;
			const resolved = path.resolve(clean);
			if (seen.has(resolved)) continue;
			seen.add(resolved);
			out.push(resolved);
		}
		return out;
	}

	function defaultWorkspacePath() {
		const defaultPath = path.join(dependencies.homedir(), 'Cometline');
		if (!fs.existsSync(defaultPath)) fs.mkdirSync(defaultPath, { recursive: true });
		return defaultPath;
	}

	function getWorkspacePath() {
		if (dependencies.environment.COMETMIND_WORKSPACE_PATH) {
			return path.resolve(dependencies.environment.COMETMIND_WORKSPACE_PATH);
		}
		return readStoredWorkspacePath() || defaultWorkspacePath();
	}

	async function chooseWorkspacePath() {
		const result = await dependencies.showOpenDialog(dependencies.getFocusedWindow(), {
			properties: ['openDirectory', 'createDirectory'],
			buttonLabel: 'Select workspace',
			title: 'Choose a workspace folder'
		});
		if (result.canceled || result.filePaths.length === 0) return null;
		return path.resolve(result.filePaths[0]);
	}

	async function selectWorkspacePath() {
		const selected = await chooseWorkspacePath();
		return selected ? writeStoredWorkspacePath(selected) : null;
	}

	async function browseWorkspacePath() {
		return chooseWorkspacePath();
	}

	function normalizeOptions(settings: unknown) {
		return {
			fallbackWorkspacePath: readStoredWorkspacePath() || defaultWorkspacePath(),
			// Keep the legacy path stable: changing the active space must not reload the runtime.
			systemPromptPath: dependencies.resolveSystemPromptPath('minako', settings)
		};
	}

	function loadSettings() {
		const runtime = readSettingsFile(fs, settingsPath());
		const desktop = readSettingsFile(fs, desktopSettingsPath());
		const saved = mergeSettingsDocuments(runtime.data, desktop.data);
		const source = validateSource(saved);
		// Do not let the default appearance masquerade as a saved legacy override.
		const current = parseAndNormalizeSettings(
			{ appearance: {}, ...saved },
			normalizeOptions(saved)
		);
		const preferences = current.app.personas.preferences ?? {};
		for (const [id, stored] of Object.entries(source.app?.personas?.preferences ?? {})) {
			if (
				!Object.hasOwn(preferences, id) ||
				!isDeepStrictEqual({ ...preferences[id], ...stored }, preferences[id])
			)
				throw new Error('Stored persona preference was not preserved');
		}
		const legacy = source.appearance?.heroComposerByPersona;
		const ids = new Set(Object.keys(legacy ?? {}));
		if (source.appearance?.heroComposer && (legacy || !source.app?.personas?.preferences))
			ids.add(current.app.personaId);
		for (const id of ids)
			if (!preferences[id]?.heroComposer)
				throw new Error('Legacy appearance was not migrated');
		assertRoster(source.app?.personas?.custom ?? [], current);
		return { runtime, desktop, current, source };
	}

	function readSavedProviderSettings() {
		return loadSettings().current;
	}

	function persist(
		snapshot: ReturnType<typeof loadSettings>,
		next: ProviderSettings,
		startup = false
	) {
		const { runtime, desktop, source } = snapshot;
		const split = splitSettingsDocument(next as unknown as JsonRecord);
		const personas = createPersonaRoster(next.app.personas?.custom).spaces;
		const paths = Object.fromEntries(
			personas.map(({ id }) => [id, dependencies.resolveSystemPromptPath(id, next)])
		);
		const preferences = next.app.personas.preferences ?? {};
		split.desktop.appearance = withoutLegacyAppearance(split.desktop.appearance);
		split.desktop.systemPromptPaths = paths;
		const legacy = !!(
			source.appearance?.heroComposerByPersona || source.appearance?.heroComposer
		);
		const combined =
			'app' in runtime.data || 'appearance' in runtime.data || 'shortcuts' in runtime.data;
		// Go consumes the prompt paths even on a clean install. On existing split
		// profiles, patch only those paths and migrated fields, not runtime defaults.
		const changes = [];
		if (!startup || runtime.text === null || combined)
			changes.push({ file: runtime, data: split.settings, backup: combined });
		if (
			!startup ||
			desktop.text === null ||
			combined ||
			legacy ||
			!isDeepStrictEqual(desktop.data.systemPromptPaths, paths)
		) {
			let data = split.desktop;
			if (startup && desktop.text !== null && !combined) {
				data = { ...desktop.data, systemPromptPaths: paths };
				if (legacy) {
					data.appearance = withoutLegacyAppearance(desktop.data.appearance);
					const app = desktop.data.app as JsonRecord | undefined;
					data.app = {
						...app,
						personas: {
							...(app?.personas as JsonRecord),
							preferences
						}
					};
				}
			}
			changes.push({ file: desktop, data, backup: true });
		}
		if (!changes.length) return;
		commitSettingsFiles(fs, dependencies.processId, changes, () => {
			const readBack = loadSettings();
			assertRoster(next.app.personas?.custom ?? [], readBack.current);
			if (
				!isDeepStrictEqual(
					readBack.source.app?.personas?.preferences ?? {},
					JSON.parse(JSON.stringify(preferences))
				)
			)
				throw new Error('Settings preferences mismatch');
		});
	}

	/** True until this profile has stored desktop settings. Ask before initializing. */
	function isFreshProfile() {
		const runtime = readSettingsFile(fs, settingsPath());
		return (
			readSettingsFile(fs, desktopSettingsPath()).text === null &&
			!['app', 'appearance', 'shortcuts'].some((key) => key in runtime.data)
		);
	}

	function initializeProviderSettings() {
		const snapshot = loadSettings();
		persist(snapshot, snapshot.current, true);
		return applyProviderEnvironmentOverrides(
			snapshot.current,
			providerEnvironmentOverrides(dependencies.environment)
		);
	}

	function readProviderSettings() {
		return applyProviderEnvironmentOverrides(
			readSavedProviderSettings(),
			providerEnvironmentOverrides(dependencies.environment)
		);
	}

	function writeProviderSettings(settings: Partial<ProviderSettings>) {
		const snapshot = loadSettings();
		const { current } = snapshot;
		const providers = Array.isArray(settings.providers)
			? normalizeProviders(settings.providers)
			: current.providers;
		const preferredProvider = String(
			settings.defaultProviderId ?? current.defaultProviderId ?? ''
		).trim();
		const preferredModel = String(
			settings.defaultModelId ?? current.defaultModelId ?? ''
		).trim();
		const { defaultProviderId, defaultModelId } = selectDefaultProviderAndModel(
			providers,
			current,
			preferredProvider,
			preferredModel
		);
		const app = { ...current.app, ...settings.app };
		if (settings.app?.personas) {
			const previous = new Map(current.app.personas.custom.map((row) => [row.id, row.job]));
			app.personas = {
				...current.app.personas,
				...settings.app.personas,
				custom: settings.app.personas.custom.map((row) =>
					row.job === undefined ? { ...row, job: previous.get(row.id) } : row
				)
			};
		}
		const personaId = dependencies.resolveNextPersonaId(settings, current);
		app.personaId = personaId;
		const next = validateSettings(
			normalizeSettings(
				{
					providers,
					defaultProviderId,
					defaultModelId,
					appearance: settings.appearance ?? current.appearance,
					shortcuts: settings.shortcuts ?? current.shortcuts,
					cometmind: settings.cometmind ?? current.cometmind,
					app
				},
				normalizeOptions({ app })
			)
		);
		assertRoster(app.personas?.custom ?? [], next);
		persist(snapshot, next);
		return next;
	}

	let liveMiniWindowLastActiveAt = 0;

	function readMiniWindowState(): MiniWindowState {
		const state = miniWindowStateFromSettings(readProviderSettings());
		return {
			...state,
			lastActiveAt: Math.max(state.lastActiveAt, liveMiniWindowLastActiveAt)
		};
	}

	function touchMiniWindowActivity() {
		liveMiniWindowLastActiveAt = Math.max(liveMiniWindowLastActiveAt, dependencies.now());
	}

	function writeMiniWindowState(partial: {
		sessionId?: unknown;
		lastActiveAt?: unknown;
	}): MiniWindowState {
		if (Number.isFinite(partial?.lastActiveAt)) {
			liveMiniWindowLastActiveAt = Math.max(
				liveMiniWindowLastActiveAt,
				Math.floor(Number(partial.lastActiveAt))
			);
		}
		return miniWindowStateFromSettings(
			writeProviderSettings(
				withMiniWindowState(readSavedProviderSettings(), {
					...partial,
					lastActiveAt: Number.isFinite(partial?.lastActiveAt)
						? partial.lastActiveAt
						: liveMiniWindowLastActiveAt > 0
							? liveMiniWindowLastActiveAt
							: undefined
				})
			)
		);
	}

	function flushMiniWindowActivity() {
		if (liveMiniWindowLastActiveAt <= 0) return readMiniWindowState();
		return writeMiniWindowState({ lastActiveAt: liveMiniWindowLastActiveAt });
	}

	function parseComposerHistoryEntry(value: unknown): ComposerHistoryEntry | null {
		if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
		const entry = value as JsonRecord;
		const display = typeof entry.display === 'string' ? entry.display : '';
		if (!display.trim()) return null;
		const text = typeof entry.text === 'string' && entry.text.trim() ? entry.text : undefined;
		const pastes = Array.isArray(entry.pastes)
			? entry.pastes.filter(
					(item): item is string => typeof item === 'string' && item.length > 0
				)
			: undefined;
		return {
			display,
			text,
			pastes: pastes?.length ? pastes : undefined,
			timestamp:
				typeof entry.timestamp === 'number' && Number.isFinite(entry.timestamp)
					? entry.timestamp
					: dependencies.now(),
			workspacePath:
				typeof entry.workspacePath === 'string'
					? entry.workspacePath
					: typeof entry.project === 'string'
						? entry.project
						: '',
			sessionId: typeof entry.sessionId === 'string' ? entry.sessionId : ''
		};
	}

	function serializeComposerHistoryEntry(entry: ComposerHistoryEntry) {
		return JSON.stringify({
			display: entry.display,
			...(entry.text && entry.text !== entry.display ? { text: entry.text } : {}),
			...(entry.pastes?.length ? { pastes: entry.pastes } : {}),
			timestamp: entry.timestamp,
			workspacePath: entry.workspacePath,
			sessionId: entry.sessionId
		});
	}

	function loadComposerHistoryEntries(): ComposerHistoryEntry[] {
		const filePath = composerHistoryPath();
		if (!fs.existsSync(filePath)) return [];
		try {
			const entries: ComposerHistoryEntry[] = [];
			for (const line of fs.readFileSync(filePath, 'utf8').split('\n')) {
				if (!line.trim()) continue;
				try {
					const entry = parseComposerHistoryEntry(JSON.parse(line));
					if (entry) entries.push(entry);
				} catch {
					/* ignore */
				}
				/* ignore */
			}
			return entries;
		} catch {
			return [];
		}
	}

	function writeComposerHistoryEntries(entries: ComposerHistoryEntry[]) {
		const body = entries.length
			? `${entries.map(serializeComposerHistoryEntry).join('\n')}\n`
			: '';
		const filePath = composerHistoryPath();
		const tempPath = `${filePath}.${dependencies.processId}.tmp`;
		fs.writeFileSync(tempPath, body, { mode: 0o600 });
		try {
			fs.chmodSync(tempPath, 0o600);
		} catch {
			/* ignore */
		}
		fs.renameSync(tempPath, filePath);
	}

	function appendComposerHistoryEntry(rawEntry: unknown): ComposerHistoryResult {
		const entry = parseComposerHistoryEntry(rawEntry);
		if (!entry)
			return {
				ok: false,
				error: 'Invalid history entry',
				entries: loadComposerHistoryEntries()
			};
		let entries = loadComposerHistoryEntries();
		entries.push(entry);
		if (entries.length > COMPOSER_HISTORY_MAX_ENTRIES) {
			entries = entries.slice(entries.length - COMPOSER_HISTORY_MAX_ENTRIES);
			writeComposerHistoryEntries(entries);
		} else {
			const filePath = composerHistoryPath();
			fs.appendFileSync(filePath, `${serializeComposerHistoryEntry(entry)}\n`, {
				mode: 0o600
			});
			try {
				fs.chmodSync(filePath, 0o600);
			} catch {
				/* ignore */
			}
			/* ignore */
		}
		return { ok: true, entries };
	}

	return {
		appendComposerHistoryEntry,
		filterExistingWorkspacePaths,
		getWorkspacePath,
		initializeProviderSettings,
		isFreshProfile,
		listRecentWorkspacePaths,
		loadComposerHistoryEntries,
		pruneWorkspaceStore,
		flushMiniWindowActivity,
		readMiniWindowState,
		readProviderSettings,
		readSavedProviderSettings,
		removeRecentWorkspacePath,
		browseWorkspacePath,
		selectWorkspacePath,
		touchMiniWindowActivity,
		writeMiniWindowState,
		writeProviderSettings,
		writeStoredWorkspacePath
	};
}
