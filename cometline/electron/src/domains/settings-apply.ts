import type {
	DesktopPatch,
	DesktopSettings
} from '../../../src/lib/features/settings/settings-patch.js';
import type { createSettingsDomain } from './settings.js';

export interface SettingsApplyDependencies {
	settings: Pick<ReturnType<typeof createSettingsDomain>, 'writeDesktopSettings'>;
	shortcuts: { refreshGlobalShortcuts(): void };
	applicationMenuTray: { configureApplicationMenu(): void };
	windows: { applyOpenAtLoginSetting(openAtLogin: boolean): unknown };
	broadcastDesktopSettingsChanged(settings: DesktopSettings): void;
}

/** Saves desktop preferences and applies them to the running app. */
export function saveDesktopSettings(
	deps: SettingsApplyDependencies,
	patch: DesktopPatch
): DesktopSettings {
	const saved = deps.settings.writeDesktopSettings(patch);
	deps.shortcuts.refreshGlobalShortcuts();
	deps.applicationMenuTray.configureApplicationMenu();
	deps.windows.applyOpenAtLoginSetting(saved.app.openAtLogin);
	deps.broadcastDesktopSettingsChanged(saved);
	return saved;
}
