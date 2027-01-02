import { z } from 'zod';
import { commitSettingsFiles, readSettingsFile } from './settings-files.js';
import {
	normalizeSettings,
	parseAndNormalizeSettings,
	validateSettings
} from '../../../src/lib/features/settings/schema.js';
import {
	desktopPart,
	type DesktopPatch,
	type DesktopSettings
} from '../../../src/lib/features/settings/settings-patch.js';
import type {
	ComposerHistoryEntry,
	ComposerHistoryResult,
	MiniWindowState
} from '../shared/api.js';
import {
	desktopDocument,
	listRecentWorkspacePathValues,
	miniWindowPatch,
	miniWindowStateFromSettings,
	pruneWorkspaceStoreValues,
	rememberWorkspacePathValue,
	storedDesktopDocument,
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
	getFocusedWindow: () => unknown;
	showOpenDialog: (
		window: unknown,
		options: WorkspaceDialogOptions
	) => Promise<WorkspaceDialogResult>;
}

const COMPOSER_HISTORY_MAX_ENTRIES = 2000;

// The shared normalizer defaults malformed containers. Check the source before it runs.
const object = z.record(z.unknown());
const storedDocument = z.object({
	shortcuts: object.optional(),
	appearance: object.optional(),
	app: z.object({ personaId: z.string().optional() }).optional()
});

function validateSource(data: JsonRecord) {
	const result = storedDocument.safeParse(data);
	if (!result.success)
		throw new Error(
			'Invalid stored settings: ' +
				result.error.issues.map((issue) => issue.path.join('.')).join(', ')
		);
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

	function loadSettings() {
		const file = readSettingsFile(fs, desktopSettingsPath());
		// CometMind owns the runtime file. Only an old combined one has anything for us.
		let combined: JsonRecord = {};
		if (!file.data.app || !file.data.appearance || !file.data.shortcuts) {
			combined = readSettingsFile(fs, settingsPath()).data;
		}
		const stored = storedDesktopDocument(file.data, combined);
		validateSource(stored);
		const { appearance, shortcuts, app } = stored;
		const current = desktopPart(parseAndNormalizeSettings({ appearance, shortcuts, app }));
		return { file, stored, current };
	}

	function persist({ file, stored }: ReturnType<typeof loadSettings>, next: DesktopSettings) {
		commitSettingsFiles(
			fs,
			dependencies.processId,
			[{ file, data: desktopDocument(stored, next), backup: true }],
			() => {
				loadSettings();
			}
		);
	}

	let createdDesktopSettings = false;

	function initializeDesktopSettings(): DesktopSettings {
		const snapshot = loadSettings();
		if (snapshot.file.text === null) {
			persist(snapshot, snapshot.current);
			createdDesktopSettings = true;
		}
		return snapshot.current;
	}

	function readDesktopSettings(): DesktopSettings {
		return loadSettings().current;
	}

	/** Saves the given fields. Anything outside appearance, shortcuts and app is ignored. */
	function writeDesktopSettings(patch: DesktopPatch): DesktopSettings {
		const snapshot = loadSettings();
		const { current } = snapshot;
		const next = desktopPart(
			validateSettings(
				normalizeSettings({
					appearance: patch.appearance ?? current.appearance,
					shortcuts: patch.shortcuts ?? current.shortcuts,
					app: { ...current.app, ...patch.app, personas: current.app.personas }
				})
			)
		);
		persist(snapshot, next);
		return next;
	}

	let liveMiniWindowLastActiveAt = 0;

	function readMiniWindowState(): MiniWindowState {
		const state = miniWindowStateFromSettings(readDesktopSettings());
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
			writeDesktopSettings({
				app: miniWindowPatch({
					...partial,
					lastActiveAt: Number.isFinite(partial?.lastActiveAt)
						? partial.lastActiveAt
						: liveMiniWindowLastActiveAt > 0
							? liveMiniWindowLastActiveAt
							: undefined
				})
			})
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
		initializeDesktopSettings,
		/** Whether this launch created the desktop settings file. */
		createdDesktopSettings: () => createdDesktopSettings,
		listRecentWorkspacePaths,
		loadComposerHistoryEntries,
		pruneWorkspaceStore,
		flushMiniWindowActivity,
		readMiniWindowState,
		readDesktopSettings,
		removeRecentWorkspacePath,
		browseWorkspacePath,
		selectWorkspacePath,
		touchMiniWindowActivity,
		writeMiniWindowState,
		writeDesktopSettings,
		writeStoredWorkspacePath
	};
}
