import {
	defaultSettings,
	normalizeSettings,
	parseAndNormalizeSettings,
	validateSettings
} from '#lib/features/settings/schema.js';
import {
	desktopPart,
	type DesktopPatch,
	type DesktopSettings
} from '#lib/features/settings/settings-patch.js';

export const LOCAL_SETTINGS_KEY = 'cometline-settings';

function readLocal(): DesktopSettings {
	try {
		const raw = localStorage.getItem(LOCAL_SETTINGS_KEY);
		if (raw) return desktopPart(parseAndNormalizeSettings(JSON.parse(raw)));
	} catch {
		/* fall through to defaults */
	}
	return desktopPart(defaultSettings());
}

/** Reads this client's preferences: the desktop file in Electron, localStorage elsewhere. */
export async function readDesktopSettings(): Promise<DesktopSettings> {
	return (await window.electronAPI?.getDesktopSettings?.()) ?? readLocal();
}

export async function writeDesktopSettings(patch: DesktopPatch): Promise<DesktopSettings> {
	if (window.electronAPI?.saveDesktopSettings) {
		return window.electronAPI.saveDesktopSettings(patch);
	}
	const stored = readLocal();
	const next = desktopPart(
		validateSettings(
			normalizeSettings({ ...stored, ...patch, app: { ...stored.app, ...patch.app } })
		)
	);
	const { personas: _roster, ...app } = next.app;
	const { heroComposer: _glow, ...appearance } = next.appearance;
	localStorage.setItem(
		LOCAL_SETTINGS_KEY,
		JSON.stringify({ appearance, shortcuts: next.shortcuts, app })
	);
	return next;
}
