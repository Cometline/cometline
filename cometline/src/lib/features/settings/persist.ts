import type { MemorySettings } from '#lib/client/cometmind.js';
import type { RuntimeReloadOutcome } from '#lib/electron-api.js';
import { runStorageRetentionAndSyncSessions } from '#lib/retention/storage-retention-sync.js';
import { normalizeSettings, validateSettings } from '#lib/features/settings/schema.js';
import { saveHeroComposerForPersona } from '#lib/hero-composer-appearance.js';
import type { RuntimeApplyAction } from '#lib/features/settings/settings-save.js';
import type { ProviderSettings } from '#lib/types.js';
import { putMemorySettings } from '#lib/client/cometmind.js';
import { connectionState } from '#lib/stores/runtime.svelte.js';

export interface PersistSettingsOptions {
	runtimeAction?: RuntimeApplyAction;
	restartCometMind?: boolean;
	memory?: MemorySettings;
}

export interface PersistSettingsResult {
	settings: ProviderSettings;
	memory?: MemorySettings;
	reload?: RuntimeReloadOutcome | null;
}

export async function persistSettings(
	draft: ProviderSettings,
	options: PersistSettingsOptions = {}
): Promise<PersistSettingsResult> {
	const runtimeAction =
		options.runtimeAction ?? (options.restartCometMind === false ? 'none' : 'restart');
	const normalized = validateSettings(
		normalizeSettings({
			...draft,
			appearance: saveHeroComposerForPersona(draft.appearance, draft.app.personaId)
		})
	);

	let saved: ProviderSettings;
	let reload: RuntimeReloadOutcome | null | undefined;
	if (window.electronAPI?.saveProviderSettings) {
		const result = await window.electronAPI.saveProviderSettings(normalized, {
			runtimeAction
		});
		saved = result.settings;
		reload = result.reload;
	} else {
		localStorage.setItem('cometline-settings', JSON.stringify(normalized));
		saved = normalized;
	}

	let memory: MemorySettings | undefined;
	if (options.memory) {
		memory = await putMemorySettings(options.memory);
	}

	if (connectionState.status === 'ready') {
		await runStorageRetentionAndSyncSessions();
	}

	if (runtimeAction === 'restart') {
		connectionState.reconnect();
	}

	return { settings: saved, memory, reload };
}
