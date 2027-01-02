import { expect, it, vi } from 'vitest';
import { defaultSettings } from '../../../src/lib/features/settings/schema.js';
import { desktopPart } from '../../../src/lib/features/settings/settings-patch.js';
import { saveDesktopSettings } from './settings-apply.js';

it('saves desktop preferences, applies them and tells every window', () => {
	const saved = desktopPart(defaultSettings());
	saved.app.openAtLogin = true;
	const deps = {
		settings: { writeDesktopSettings: vi.fn(() => saved) },
		shortcuts: { refreshGlobalShortcuts: vi.fn() },
		applicationMenuTray: { configureApplicationMenu: vi.fn() },
		windows: { applyOpenAtLoginSetting: vi.fn() },
		broadcastDesktopSettingsChanged: vi.fn()
	};
	const patch = { app: { openAtLogin: true } };
	expect(saveDesktopSettings(deps, patch)).toBe(saved);
	expect(deps.settings.writeDesktopSettings).toHaveBeenCalledWith(patch);
	expect(deps.shortcuts.refreshGlobalShortcuts).toHaveBeenCalled();
	expect(deps.applicationMenuTray.configureApplicationMenu).toHaveBeenCalled();
	expect(deps.windows.applyOpenAtLoginSetting).toHaveBeenCalledWith(true);
	expect(deps.broadcastDesktopSettingsChanged).toHaveBeenCalledWith(saved);
});
