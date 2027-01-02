import type { RuntimeReloadOutcome } from '#lib/electron-api.js';
import type { SettingsSection } from './pending-settings.js';
import type { RuntimeApplyAction } from './settings-apply.js';

function runtimeNoteFor(
	runtimeAction: RuntimeApplyAction,
	reload?: RuntimeReloadOutcome | null
): string {
	if (reload === undefined) {
		if (runtimeAction === 'restart') return ' CometMind restarted.';
		if (runtimeAction === 'gateway') return ' Gateway restarted.';
		if (runtimeAction === 'reload') return ' CometMind reloaded.';
		return '';
	}
	if (reload === null) return '';
	if (reload.action === 'restart-fallback') {
		return reload.healthy
			? ` CometMind reload failed and restarted instead (${reload.error ?? 'unknown error'}).`
			: ` CometMind reload failed and the restart did not come back up (${reload.error ?? 'unknown error'}). Check the CometMind log.`;
	}
	if (!reload.healthy) {
		return reload.action === 'restart'
			? ' CometMind restarted but is not responding yet. Check the CometMind log.'
			: ' CometMind reloaded but is not responding yet. Check the CometMind log.';
	}
	if (runtimeAction === 'gateway' || reload.action === 'gateway') {
		return ' Gateway restarted.';
	}
	return reload.action === 'restart' ? ' CometMind restarted.' : ' CometMind reloaded.';
}

export function saveStatusMessage(
	section: SettingsSection,
	runtimeAction: RuntimeApplyAction,
	reload?: RuntimeReloadOutcome | null
): string {
	if (runtimeAction === 'none') return 'Changes saved.';
	switch (section) {
		case 'models':
		case 'app':
		case 'memory':
			return `Changes saved.${runtimeNoteFor(runtimeAction, reload)}`;
		default:
			return 'Changes saved.';
	}
}
