import {
	parseSettingsApplyException,
	settingsApplyAction,
	type RuntimeApplyAction,
	type SettingsPatch
} from '../../../src/lib/features/settings/settings-apply.js';
import type { ProviderSettings } from '../../../src/lib/types.js';
import type { RuntimeReloadOutcome, SaveProviderSettingsResult } from '../shared/api.js';
import type { CometMindLifecycle } from './cometmind-lifecycle.js';
import type { createSettingsDomain } from './settings.js';

type Runtime = Pick<CometMindLifecycle, 'start' | 'stop' | 'reload' | 'waitForHealth'>;

export interface SettingsApplyDependencies {
	settings: Pick<
		ReturnType<typeof createSettingsDomain>,
		'readProviderSettings' | 'writeProviderSettings'
	>;
	cometMind: Runtime;
	personas: { syncGateways(): Promise<void> };
	shortcuts: { refreshGlobalShortcuts(): void };
	applicationMenuTray: { configureApplicationMenu(): void };
	windows: { applyOpenAtLoginSetting(openAtLogin: boolean): unknown };
	broadcastProviderSettingsChanged(settings: ProviderSettings): void;
}

async function applyToRuntime(
	runtime: Runtime,
	action: RuntimeApplyAction
): Promise<RuntimeReloadOutcome | null> {
	switch (action) {
		case 'restart':
			await runtime.stop();
			runtime.start();
			return { action, healthy: await runtime.waitForHealth() };
		case 'reload':
			return runtime.reload();
		case 'gateway':
			return { action, healthy: await runtime.waitForHealth() };
		case 'none':
			return null;
	}
}

/**
 * Returns a writer that saves settings and applies whatever the runtime needs for
 * that change. Saves run one at a time, so each one diffs against a settled state.
 */
export function createSettingsSaver(deps: SettingsApplyDependencies) {
	let queue: Promise<unknown> = Promise.resolve();
	return (draft: SettingsPatch, rawException?: unknown): Promise<SaveProviderSettingsResult> => {
		const result = queue.then(() => saveAndApplySettings(deps, draft, rawException));
		queue = result.catch(() => undefined);
		return result;
	};
}

async function saveAndApplySettings(
	deps: SettingsApplyDependencies,
	draft: SettingsPatch,
	rawException?: unknown
): Promise<SaveProviderSettingsResult> {
	const exception = parseSettingsApplyException(rawException);
	const previous = deps.settings.readProviderSettings();
	// A global settings draft never owns the current space or the roster.
	const saved = deps.settings.writeProviderSettings({
		...draft,
		app: {
			...previous.app,
			...draft.app,
			personaId: previous.app.personaId,
			personas: previous.app.personas
		}
	});
	// Compare like with like: only reads include environment overrides.
	const action = settingsApplyAction(previous, deps.settings.readProviderSettings(), exception);

	deps.shortcuts.refreshGlobalShortcuts();
	deps.applicationMenuTray.configureApplicationMenu();
	const reload = await applyToRuntime(deps.cometMind, action);
	await deps.personas.syncGateways();
	deps.windows.applyOpenAtLoginSetting(saved.app?.openAtLogin);
	const latest = deps.settings.readProviderSettings();
	deps.broadcastProviderSettingsChanged(latest);
	return { settings: latest, action, reload };
}
