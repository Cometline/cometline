import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { listAllSessions } from '#lib/client/cometmind.js';
import { normalizePersonaId } from '#lib/personas/index.js';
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

export function spaceSessions(id: string): Session[] {
	if (id === foreground.id) return sessionStore.sessions;
	return foreground.preview?.id === id ? foreground.preview.sessions : [];
}

async function loadSpace(id: string) {
	const { sessions } = await listAllSessions(id);
	const owned = sessions.filter((session) => (session.persona_id || 'minako') === id);
	unreadSessionOutputStore.rememberSessions(owned);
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
	if (foreground.switching) return false;
	const settings = external ?? settingsStore.settings;
	if (normalizePersonaId(id, settings.app.personas.custom) !== id) return false;
	const previous = foreground.id;
	if (previous === id && !sessionId) return true;
	const oldList = sessionStore.sessions;
	const oldSession = sessionStore.current;
	foreground.switching = true;
	++previewGeneration;
	try {
		const ready = foreground.preview?.id === id ? foreground.preview.sessions : null;
		const sessions = ready ?? (await loadSpace(id));
		const requested = sessionId
			? sessions.find((session) => session.id === sessionId)
			: undefined;
		if (sessionId && !requested) throw new Error('This conversation is no longer available.');
		const saved = external ?? (previous === id ? settings : await persistSelection(id));
		foreground.preview = { id: previous, sessions: oldList };
		foreground.id = id;
		settingsStore.apply(saved);
		sessionStore.setSessions(sessions);
		const target = requested ?? recentSession(sessions);
		if (target) await navigateToSession(target);
		else await goto(resolve('/'));
		return true;
	} catch (error) {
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
		foreground.switching = false;
	}
}
