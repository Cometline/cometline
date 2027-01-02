import type { DeleteCustomPersonaResult, SaveCustomPersonaResult } from '#lib/electron-api.js';
import { settingsStore } from '#lib/stores/settings.svelte.js';
import type { PatchPreferences } from './persona-preference-draft.svelte';
import type { PersonaSavePayload } from './settings-panel-persona-editor.svelte';

const unavailable = {
	ok: false,
	error: 'Custom personas are only available in the desktop app.'
} as const;

async function afterPersonaWrite<T extends { ok: boolean }>(pending: Promise<T>) {
	const result = await pending;
	if (result.ok) {
		const before = settingsStore.settings;
		const settings = await window.electronAPI?.getProviderSettings?.();
		if (settings && settingsStore.settings === before) settingsStore.apply(settings);
	}
	return result;
}

/** The desktop-backed dependencies of the persona editor. */
export const personaEditorBackend = {
	getApp: () => settingsStore.settings.app,
	patchPersonaPreferences: ((id, changes, expected) =>
		settingsStore.patchPersonaPreferences(id, changes, expected)) satisfies PatchPreferences,
	saveCustomPersona: async (payload: PersonaSavePayload): Promise<SaveCustomPersonaResult> =>
		window.electronAPI?.saveCustomPersona
			? afterPersonaWrite(window.electronAPI.saveCustomPersona(payload))
			: unavailable,
	deleteCustomPersona: async (id: string): Promise<DeleteCustomPersonaResult> =>
		window.electronAPI?.deleteCustomPersona
			? afterPersonaWrite(window.electronAPI.deleteCustomPersona(id))
			: unavailable
};
