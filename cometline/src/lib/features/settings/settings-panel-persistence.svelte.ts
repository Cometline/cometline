import type { DeleteCustomPersonaResult, SaveCustomPersonaResult } from '#lib/electron-api.js';
import { settingsStore } from '#lib/stores/settings.svelte.js';
import type { PersonaSavePayload } from './settings-panel-persona-editor.svelte';

export function createSettingsPanelPersistence() {
	async function refreshAfterPersonaChange() {
		const before = settingsStore.settings;
		const settings = await window.electronAPI?.getProviderSettings?.();
		if (settings && settingsStore.settings === before) settingsStore.apply(settings);
	}
	async function saveCustomPersona(
		payload: PersonaSavePayload
	): Promise<SaveCustomPersonaResult> {
		if (!window.electronAPI?.saveCustomPersona) {
			return { ok: false, error: 'Custom personas are only available in the desktop app.' };
		}
		const result = await window.electronAPI.saveCustomPersona(payload);
		if (result.ok) await refreshAfterPersonaChange();
		return result;
	}

	async function deleteCustomPersona(id: string): Promise<DeleteCustomPersonaResult> {
		if (!window.electronAPI?.deleteCustomPersona) {
			return { ok: false, error: 'Custom personas are only available in the desktop app.' };
		}
		const result = await window.electronAPI.deleteCustomPersona(id);
		if (result.ok) await refreshAfterPersonaChange();
		return result;
	}

	return {
		saveCustomPersona,
		deleteCustomPersona
	};
}
