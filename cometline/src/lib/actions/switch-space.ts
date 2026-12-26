import { gotoHome } from '#lib/routes/session-route.js';
import { listAllSessions } from '#lib/client/cometmind.js';
import { DEFAULT_PERSONA_ID, normalizePersonaId } from '#lib/personas/index.js';
import { activeSpaceId } from '#lib/space-id.js';
import { appToastStore } from '#lib/stores/app-toasts.svelte.js';
import { foreground } from '#lib/stores/foreground.svelte.js';
import { sessionStore } from '#lib/stores/session.svelte.js';
import { settingsStore } from '#lib/stores/settings.svelte.js';
import { unreadSessionOutputStore } from '#lib/stores/unread-session-output.svelte.js';
import type { ProviderSettings, Session } from '#lib/types.js';
import { recentSession } from './bootstrap-home-session';
import { navigateToSession } from './navigate-to-session';

export { activeSpaceId };

let previewGeneration = 0;
let switchGeneration = 0;
const spaceLists = new Map<string, Session[]>();
const spacePhases = new Map<string, string>();

export function resetSpaceLists() {
	spaceLists.clear();
	spacePhases.clear();
}

export function spacePhase(sessionId: string): string | undefined {
	return spacePhases.get(sessionId);
}

export function noteSpacePhase(sessionId: string, phase: string) {
	if (!phase) {
		spacePhases.delete(sessionId);
		return;
	}
	spacePhases.set(sessionId, phase);
}

export function spaceSessions(id: string): Session[] {
	if (id === foreground.id) return sessionStore.sessions;
	return spaceLists.get(id) ?? (foreground.preview?.id === id ? foreground.preview.sessions : []);
}

export function setSpaceSessionRunning(sessionId: string, running: boolean): boolean {
	for (const sessions of spaceLists.values()) {
		const index = sessions.findIndex((item) => item.id === sessionId);
		if (index < 0) continue;
		const current = sessions[index];
		if (!current) return true;
		if (!running) spacePhases.delete(sessionId);
		if (current.running === running) return true;
		sessions[index] = { ...current, running };
		return true;
	}
	if (foreground.preview?.sessions.some((item) => item.id === sessionId)) {
		foreground.preview = {
			...foreground.preview,
			sessions: foreground.preview.sessions.map((item) =>
				item.id === sessionId ? { ...item, running } : item
			)
		};
		return true;
	}
	return false;
}

export async function noteSpaceRun(sessionId: string, running: boolean): Promise<void> {
	if (setSpaceSessionRunning(sessionId, running)) return;
	if (sessionStore.sessions.some((item) => item.id === sessionId)) return;
	const ids = [
		'orb',
		'minako',
		'souma',
		...settingsStore.settings.app.personas.custom.map((persona) => persona.id)
	];
	for (const id of ids) {
		if (id === foreground.id) continue;
		try {
			const sessions = await loadSpace(id);
			if (sessions.some((item) => item.id === sessionId)) return;
		} catch {
			continue;
		}
	}
}

async function loadSpace(id: string) {
	const { sessions } = await listAllSessions(id);
	const owned = sessions.filter((session) => (session.persona_id || DEFAULT_PERSONA_ID) === id);
	unreadSessionOutputStore.rememberSessions(owned);
	spaceLists.set(id, owned);
	return owned;
}

export async function previewSpace(id: string) {
	if (id === foreground.id || foreground.switching) return;
	const generation = ++previewGeneration;
	try {
		const sessions = await loadSpace(id);
		if (generation === previewGeneration) foreground.preview = { id, sessions };
	} catch {
		// A preview is speculative. Only report an error if the user commits.
		if (generation === previewGeneration) foreground.preview = null;
	}
}

async function persistSelection(id: string) {
	if (window.electronAPI?.selectSpace) return window.electronAPI.selectSpace(id);
	const current = settingsStore.settings;
	const next = { ...current, app: { ...current.app, personaId: id } };
	localStorage.setItem('cometline-settings', JSON.stringify(next));
	return next;
}

export async function switchSpace(
	id: string,
	sessionId?: string,
	external?: ProviderSettings
): Promise<boolean> {
	const settings = external ?? settingsStore.settings;
	if (normalizePersonaId(id, settings.app.personas.custom) !== id) return false;
	const previous = foreground.id;
	if (previous === id && !sessionId && !foreground.switching) return true;
	const oldList = sessionStore.sessions;
	const oldSession = sessionStore.current;
	const generation = ++switchGeneration;
	const current = () => generation === switchGeneration;
	async function keep<T>(value: Promise<T>) {
		const result = await value;
		if (!current()) return null;
		return result;
	}
	const claimed = foreground.switching;
	foreground.switching = true;
	++previewGeneration;
	try {
		const ready =
			!claimed && foreground.preview?.id === id ? foreground.preview.sessions : null;
		const sessions = ready ?? (await keep(loadSpace(id)));
		if (!sessions) return false;
		const requested = sessionId
			? sessions.find((session) => session.id === sessionId)
			: undefined;
		if (sessionId && !requested) throw new Error('This conversation is no longer available.');
		const saved = external ?? (previous === id ? settings : await keep(persistSelection(id)));
		if (!saved) return false;
		spaceLists.set(previous, oldList);
		foreground.preview = { id: previous, sessions: oldList };
		foreground.id = id;
		settingsStore.apply(saved);
		sessionStore.setSessions(sessions);
		const target = requested ?? recentSession(sessions);
		if (target) await keep(navigateToSession(target));
		else await keep(gotoHome());
		return current();
	} catch (error) {
		if (!current()) return false;
		if (foreground.id !== previous) {
			foreground.id = previous;
			sessionStore.setSessions(oldList);
			sessionStore.selectSession(oldSession);
			settingsStore.apply(await persistSelection(previous).catch(() => settings));
		}
		appToastStore.error(
			'Could not switch space',
			error instanceof Error ? error.message : String(error)
		);
		return false;
	} finally {
		if (current()) foreground.switching = false;
	}
}
