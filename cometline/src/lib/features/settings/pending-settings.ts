import { cloneCometMindSettings, normalizeCometMindSettings } from '#lib/cometmind-settings.js';
import type { ProviderConfig, ProviderSettings } from '#lib/types.js';

export type SettingsSection =
	| 'models'
	| 'memory'
	| 'agent'
	| 'connector'
	| 'appearance'
	| 'shortcuts'
	| 'app';

function cloneProvider(provider: ProviderConfig): ProviderConfig {
	return {
		...provider,
		models: [...provider.models],
		enabledModels: [...provider.enabledModels]
	};
}

export function pendingSettingsSnapshot(settings: ProviderSettings): string {
	const cometmind = cloneCometMindSettings(normalizeCometMindSettings(settings.cometmind));
	const { enabled: _discordEnabled, ...discordPending } = cometmind.gateway.discord;

	return JSON.stringify({
		providers: settings.providers.map(cloneProvider),
		defaultModelId: settings.defaultModelId ?? '',
		defaultProviderId: settings.defaultProviderId ?? '',
		appearance: {
			heroComposer: { ...settings.appearance.heroComposer },
			heroComposerByPersona: settings.appearance.heroComposerByPersona,
			caretTrail: { ...settings.appearance.caretTrail },
			terminal: { ...settings.appearance.terminal },
			responseCompleteSound: { ...settings.appearance.responseCompleteSound }
		},
		app: {
			personaId: settings.app?.personaId ?? 'minako',
			personas: settings.app?.personas?.custom ?? [],
			miniWindowInactivityTimeoutMinutes:
				settings.app?.miniWindowInactivityTimeoutMinutes ?? 30
		},
		cometmind: {
			...cometmind,
			gateway: { discord: discordPending }
		}
	});
}

export function settingsPendingDirty(
	draft: ProviderSettings,
	persisted: ProviderSettings
): boolean {
	return pendingSettingsSnapshot(draft) !== pendingSettingsSnapshot(persisted);
}

function modelsSectionSnapshot(settings: ProviderSettings): string {
	const cometmind = cloneCometMindSettings(normalizeCometMindSettings(settings.cometmind));
	return JSON.stringify({
		providers: settings.providers.map(cloneProvider),
		defaultModelId: settings.defaultModelId ?? '',
		defaultProviderId: settings.defaultProviderId ?? '',
		titleProviderId: cometmind.titleProviderId,
		titleModelId: cometmind.titleModelId,
		extractionProviderId: cometmind.memory.extractionProviderId,
		extractionModel: cometmind.memory.extractionModel
	});
}

function agentSectionSnapshot(settings: ProviderSettings): string {
	const cometmind = cloneCometMindSettings(normalizeCometMindSettings(settings.cometmind));
	const { enabled: _discordEnabled, ...discordPending } = cometmind.gateway.discord;
	return JSON.stringify({
		systemPromptPath: cometmind.systemPromptPath,
		logLevel: cometmind.logLevel,
		acp: cometmind.acp,
		skills: cometmind.skills,
		gateway: { discord: discordPending }
	});
}

function connectorSectionSnapshot(settings: ProviderSettings): string {
	const cometmind = cloneCometMindSettings(normalizeCometMindSettings(settings.cometmind));
	return JSON.stringify({ mcp: cometmind.mcp });
}

function appearanceSectionSnapshot(settings: ProviderSettings): string {
	return JSON.stringify({
		appearance: {
			heroComposer: { ...settings.appearance.heroComposer },
			heroComposerByPersona: settings.appearance.heroComposerByPersona,
			caretTrail: { ...settings.appearance.caretTrail },
			terminal: { ...settings.appearance.terminal },
			responseCompleteSound: { ...settings.appearance.responseCompleteSound }
		},
		personaId: settings.app?.personaId ?? 'minako',
		personas: settings.app?.personas?.custom ?? []
	});
}

function appSectionSnapshot(settings: ProviderSettings): string {
	const cometmind = cloneCometMindSettings(normalizeCometMindSettings(settings.cometmind));
	return JSON.stringify({
		storage: cometmind.storage,
		miniWindowInactivityTimeoutMinutes: settings.app?.miniWindowInactivityTimeoutMinutes ?? 30
	});
}

export function sectionPendingDirty(
	section: SettingsSection,
	draft: ProviderSettings,
	persisted: ProviderSettings
): boolean {
	switch (section) {
		case 'models':
			return modelsSectionSnapshot(draft) !== modelsSectionSnapshot(persisted);
		case 'agent':
			return agentSectionSnapshot(draft) !== agentSectionSnapshot(persisted);
		case 'connector':
			return connectorSectionSnapshot(draft) !== connectorSectionSnapshot(persisted);
		case 'appearance':
			return appearanceSectionSnapshot(draft) !== appearanceSectionSnapshot(persisted);
		case 'app':
			return appSectionSnapshot(draft) !== appSectionSnapshot(persisted);
		case 'shortcuts':
			return false;
		case 'memory':
			return false;
		default:
			return false;
	}
}

export const SECTION_PERSISTENCE_HINTS: Record<
	SettingsSection,
	{ pending?: string; instant?: string; action?: string }
> = {
	models: {
		pending: 'Provider config and model roles',
		action: 'Fetch models and Codex sign-in'
	},
	memory: {
		pending: 'Retrieval, lifecycle, and embedding settings',
		instant: 'Adding or deleting individual memories',
		action: 'Compaction preview and run'
	},
	agent: {
		pending: 'Runtime, skills, and Discord fields',
		instant: 'Discord gateway Run toggle',
		action: 'Discord gateway actions'
	},
	connector: {
		pending: 'Default and custom MCP connectors',
		action: 'Connect, test, and refresh MCP servers'
	},
	appearance: {
		pending: 'Hero composer, terminal, caret trail, response sound, and persona'
	},
	shortcuts: {
		instant: 'Every shortcut binding'
	},
	app: {
		pending: 'Session storage, retention, and mini window timeout',
		instant: 'Open at login, screen capture preference',
		action: 'Export, import, workspace, and updates'
	}
};
