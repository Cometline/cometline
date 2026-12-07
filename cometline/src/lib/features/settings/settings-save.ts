import type { RuntimeReloadOutcome } from '#lib/electron-api.js';
import type { ProviderSettings } from '#lib/types.js';
import type { SettingsSection } from '#lib/features/settings/settings-controller.svelte.js';

export type RuntimeApplyAction = 'none' | 'reload' | 'restart' | 'gateway';

function gatewayChanged(persisted: ProviderSettings, next: ProviderSettings): boolean {
	return (
		JSON.stringify(persisted.cometmind.gateway ?? null) !==
		JSON.stringify(next.cometmind.gateway ?? null)
	);
}

function processLevelServeChanged(persisted: ProviderSettings, next: ProviderSettings): boolean {
	const before = persisted.cometmind as ProviderSettings['cometmind'] & {
		host?: string;
		port?: number;
	};
	const after = next.cometmind as ProviderSettings['cometmind'] & {
		host?: string;
		port?: number;
	};
	return (
		before.host !== after.host ||
		before.port !== after.port ||
		before.logLevel !== after.logLevel
	);
}

export function runtimeActionForSettingsSave(
	persisted: ProviderSettings,
	next: ProviderSettings
): RuntimeApplyAction {
	const providersChanged = JSON.stringify(persisted.providers) !== JSON.stringify(next.providers);
	const cometmindChanged = JSON.stringify(persisted.cometmind) !== JSON.stringify(next.cometmind);
	if (!providersChanged && !cometmindChanged) return 'none';

	if (processLevelServeChanged(persisted, next)) {
		return 'restart';
	}

	const gatewaysChanged = gatewayChanged(persisted, next);
	const withoutGateway = (settings: ProviderSettings) => {
		const { gateway: _gateway, ...rest } = settings.cometmind;
		return rest;
	};
	const otherCometmindEqual =
		JSON.stringify(withoutGateway(persisted)) === JSON.stringify(withoutGateway(next));
	if (gatewaysChanged && otherCometmindEqual && !providersChanged) {
		return 'gateway';
	}

	return 'reload';
}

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
	personaIdChanged = false,
	reload?: RuntimeReloadOutcome | null
): string {
	const runtimeNote = runtimeNoteFor(runtimeAction, reload);
	switch (section) {
		case 'models':
			return runtimeAction === 'none' ? 'Changes saved.' : `Changes saved.${runtimeNote}`;
		case 'agent':
			return `Changes saved.${runtimeNote}`;
		case 'appearance':
			return personaIdChanged || runtimeAction !== 'none'
				? `Changes saved.${runtimeNote}`
				: 'Changes saved.';
		case 'app':
			return 'Changes saved.';
		case 'memory':
			return `Changes saved.${runtimeNote}`;
		default:
			return 'Changes saved.';
	}
}
