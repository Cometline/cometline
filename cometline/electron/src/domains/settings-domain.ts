import { publishSettingsFile } from './settings-files.js';
import type { DesktopSettings } from '../../../src/lib/features/settings/settings-patch.js';
import type { ProviderSettings } from '../../../src/lib/types.js';
import type { MiniWindowState } from '../shared/api.js';

type JsonRecord = Record<string, unknown>;

export const DESKTOP_TOP_LEVEL_KEYS = ['appearance', 'shortcuts', 'app'] as const;

export interface WorkspaceStore {
	workspacePath: string;
	recentPaths: string[];
}

type JsonFileSystem = Parameters<typeof publishSettingsFile>[0];

const record = (value: unknown): JsonRecord =>
	value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonRecord) : {};

/** The desktop keys stored on disk. An old combined settings file may still hold some. */
export function storedDesktopDocument(desktop: JsonRecord, combined: JsonRecord): JsonRecord {
	const out: JsonRecord = { ...desktop };
	for (const key of DESKTOP_TOP_LEVEL_KEYS) {
		if (out[key] === undefined && combined[key] !== undefined) out[key] = combined[key];
	}
	return out;
}

const keep = (source: JsonRecord, keys: string[]) =>
	Object.fromEntries(keys.filter((key) => key in source).map((key) => [key, source[key]]));

/**
 * The document to store. CometMind imports personas from the keys older
 * releases wrote here, so those stay exactly as they were.
 */
export function desktopDocument(stored: JsonRecord, next: DesktopSettings): JsonRecord {
	const { heroComposer: _glow, ...appearance } = next.appearance;
	const { personas: _roster, ...app } = next.app;
	return {
		...stored,
		appearance: {
			...appearance,
			...keep(record(stored.appearance), ['heroComposer', 'heroComposerByPersona'])
		},
		shortcuts: next.shortcuts,
		app: { ...app, ...keep(record(stored.app), ['personas']) }
	};
}

export function writeJsonFileAtomic(
	fs: JsonFileSystem,
	targetPath: string,
	data: unknown,
	mode: number,
	processId: number
) {
	publishSettingsFile(fs, targetPath, JSON.stringify(data, null, 2), mode, processId);
}

export function miniWindowStateFromSettings(settings: {
	app?: Partial<ProviderSettings['app']>;
}): MiniWindowState {
	return {
		sessionId: String(settings.app?.miniWindowSessionId || ''),
		lastActiveAt: Number(settings.app?.miniWindowLastActiveAt || 0),
		inactivityTimeoutMinutes: Number(settings.app?.miniWindowInactivityTimeoutMinutes || 30)
	};
}

export function miniWindowPatch(
	partial: { sessionId?: unknown; lastActiveAt?: unknown } | null | undefined
): Partial<ProviderSettings['app']> {
	return {
		...(typeof partial?.sessionId === 'string'
			? { miniWindowSessionId: partial.sessionId }
			: {}),
		...(Number.isFinite(partial?.lastActiveAt)
			? { miniWindowLastActiveAt: Math.max(0, Math.floor(Number(partial?.lastActiveAt))) }
			: {})
	};
}

export function pruneWorkspaceStoreValues(
	store: WorkspaceStore,
	workspacePathExists: (candidate: string) => boolean
) {
	let workspacePath = store.workspacePath;
	if (workspacePath && !workspacePathExists(workspacePath)) workspacePath = '';
	const recentPaths = store.recentPaths.filter((item) => workspacePathExists(item));
	const removedRecent = store.recentPaths.length - recentPaths.length;
	const clearedCurrent = Boolean(store.workspacePath && !workspacePath);
	return {
		store: { workspacePath, recentPaths },
		removedRecent,
		clearedCurrent,
		changed: clearedCurrent || removedRecent > 0
	};
}

export function rememberWorkspacePathValue(
	store: WorkspaceStore,
	workspacePath: string,
	resolvePath: (candidate: string) => string
) {
	const clean = resolvePath(workspacePath);
	return {
		workspacePath: clean,
		recentPaths: [
			clean,
			...store.recentPaths.filter((item) => resolvePath(item) !== clean)
		].slice(0, 20)
	};
}

export function listRecentWorkspacePathValues(
	store: WorkspaceStore,
	workspacePathExists: (candidate: string) => boolean,
	resolvePath: (candidate: string) => string
) {
	const seen = new Set<string>();
	const out: string[] = [];
	const add = (candidate: string) => {
		const clean = String(candidate || '').trim();
		if (!clean || !workspacePathExists(clean)) return;
		const resolved = resolvePath(clean);
		if (seen.has(resolved)) return;
		seen.add(resolved);
		out.push(resolved);
	};
	add(store.workspacePath);
	for (const item of store.recentPaths) add(item);
	return out;
}
