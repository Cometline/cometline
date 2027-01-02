import type { MemorySettings } from '#lib/client/cometmind.js';

export type CodexAuthStatus = {
	authenticated: boolean;
	authPath: string;
	accountID?: string;
	error?: string;
};

export type XaiAuthStatus = {
	authenticated: boolean;
	authPath: string;
	error?: string;
};

export type CometMindPanelRef = {
	syncFields?: () => void;
};

export type MemoryPanelRef = {
	isDirty?: () => boolean;
	isBusy?: () => boolean;
	buildSavePayload?: () => MemorySettings;
	applySavedMemory?: (memory: MemorySettings) => void;
};

export type SettingsPanelMode = 'modal' | 'window';
