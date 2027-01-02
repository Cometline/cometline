import { listGateways } from '#lib/client/settings.js';
import { settingsStore } from '#lib/stores/settings.svelte.js';
import { personaApi, type PersonaSavePayload } from './persona-api';
import type { PatchPreferences } from './persona-preference-draft.svelte';

async function afterPersonaWrite<T extends { ok: boolean }>(pending: Promise<T>) {
	const result = await pending;
	// The write is stored either way; the next change event catches up.
	if (result.ok) await settingsStore.refreshPersonas().catch(() => {});
	return result;
}

/** The CometMind-backed dependencies of the persona editor. */
export const personaEditorBackend = {
	getApp: () => settingsStore.settings.app,
	async gatewayStatus(id: string) {
		const gateway = (await listGateways()).find((g) => g.persona_id === id);
		if (!gateway) return '';
		return gateway.running ? 'Running' : gateway.error || 'Stopped';
	},
	patchPersonaPreferences: ((id, changes, expected) =>
		settingsStore.patchPersonaPreferences(id, changes, expected)) satisfies PatchPreferences,
	saveCustomPersona: (payload: PersonaSavePayload) => afterPersonaWrite(personaApi.save(payload)),
	installPersona: (id: string) => afterPersonaWrite(personaApi.install(id)),
	resetPersona: (id: string) => afterPersonaWrite(personaApi.reset(id)),
	deleteCustomPersona: (id: string) => afterPersonaWrite(personaApi.remove(id))
};
