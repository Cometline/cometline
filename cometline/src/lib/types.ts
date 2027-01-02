import type {
	AgentMode,
	ImageAttachment,
	MediaAttachment,
	MemoryWire,
	MessageContextRef,
	TokenUsage,
	WebContext
} from '#lib/generated/cometmind-api/index.js';

export type {
	AgentMode,
	CreateSessionRequest,
	ImageAttachment,
	MediaAttachment,
	MemoryWire,
	MessageContextRef,
	PostMessageRequest,
	Session,
	SessionListResponse,
	StreamEvent,
	TokenUsage,
	TranscriptItem,
	TranscriptResponse,
	UpdateSessionRequest,
	WebContext,
	Workspace
} from '#lib/generated/cometmind-api/index.js';
export type {
	Skill as SkillResource,
	ListSkillsResponse as SkillListResponse,
	SyncSkillsResponse as SkillSyncResponse
} from '#lib/generated/cometmind-api/index.js';

export type ProviderMethod =
	| 'openai-compatible'
	| 'openai'
	| 'anthropic'
	| 'opencode-go'
	| 'codex'
	| 'xai'
	| 'ollama';

export interface ProviderConfig {
	id: string;
	name: string;
	method: ProviderMethod;
	enabled: boolean;
	baseURL: string;
	apiKey: string;
	selectedModel: string;
	models: string[];
	enabledModels: string[];
	/** Models typed in by hand. A refetch keeps them even when the provider's list omits them. */
	manualModels?: string[];
}

export interface FetchProviderModelsResult {
	models: string[];
}

export type TerminalStatus = 'running' | 'exited';

export interface TerminalSnapshot {
	sessionId: string;
	status: TerminalStatus;
	exitCode: number | null;
	generation: number;
	shell: string;
	output: string;
}

export interface HeroComposerAppearance {
	presetId: 'clay' | 'blue' | 'rose' | 'custom';
	glowColor: string;
	ringColor: string;
	customPreset?: {
		glowColor: string;
		ringColor: string;
	};
}

export interface CaretTrailSettings {
	enabled: boolean;
	intensity: number;
	speed: number;
}

export type TerminalThemeId = 'cometline-dark' | 'dracula' | 'gruvbox-dark' | 'solarized-dark';

export interface TerminalAppearanceSettings {
	fontSize: number;
	theme: TerminalThemeId;
}

export interface ResponseCompleteSoundSettings {
	enabled: boolean;
	volume: number;
}

export interface AppearanceSettings {
	heroComposer: HeroComposerAppearance;
	caretTrail: CaretTrailSettings;
	terminal: TerminalAppearanceSettings;
	responseCompleteSound: ResponseCompleteSoundSettings;
}

import type { KeyboardShortcuts } from '#lib/keyboard-shortcuts.js';
export type {
	KeyboardShortcuts,
	ShortcutAction,
	ShortcutBinding
} from '#lib/keyboard-shortcuts.js';

import type { CometMindSettings } from '#lib/cometmind-settings.js';

export interface CustomPersona {
	id: string;
	name: string;
	avatarPath: string;
	avatarToken: string;
	job?: string;
	soulPath: string;
	createdAt: number;
}

export interface PersonaDiscordGateway {
	enabled: boolean;
	botToken: string;
	botTokenEnv: string;
	providerId: string;
	modelId: string;
	allowedUsers: string[];
	allowedChannels: string[];
	requireMention: boolean;
	workspacePath: string;
}

export interface PersonaPreferences {
	defaultModel?: { providerId: string; modelId: string };
	heroComposer?: HeroComposerAppearance;
	discord?: PersonaDiscordGateway;
	legacyModelId?: string;
	modelImported?: boolean;
}

export type PersonaPreferenceChanges = {
	[Key in 'defaultModel' | 'heroComposer' | 'discord']?: NonNullable<
		PersonaPreferences[Key]
	> | null;
};

export interface AppSettings {
	openAtLogin: boolean;
	hasSeenIntro: boolean;
	hasCompletedSetup: boolean;
	hasDismissedSetupWizard: boolean;
	personaId: string;
	personas: { custom: CustomPersona[]; preferences?: Record<string, PersonaPreferences> };
	miniWindowSessionId: string;
	miniWindowLastActiveAt: number;
	miniWindowInactivityTimeoutMinutes: number;
	workspacePanelWidth: number;
	workspacePanelRatio: number;
	confirmCloseOnCmdW: boolean;
	confirmBeforeDeletingChats: boolean;
	confirmBeforeDeletingMedia: boolean;
	fileSearchSource: 'wiki' | 'workspace' | 'content';
	screenCapturePreferred: boolean;
}

export interface ProviderSettings {
	providers: ProviderConfig[];
	defaultModelId: string;
	defaultProviderId: string;
	appearance: AppearanceSettings;
	shortcuts: KeyboardShortcuts;
	app: AppSettings;
	cometmind: CometMindSettings;
}

export type SubagentProgressEntry =
	| { kind: 'stream'; channel: 'message' | 'thought' | 'plan'; text: string }
	| { kind: 'tool'; title: string; status: string; calls: number }
	| { kind: 'status'; text: string };

export type ChatItem =
	| {
			id: string;
			type: 'user';
			text: string;
			images?: ImageAttachment[];
			contexts?: MessageContextRef[];
			reveal?: boolean;
	  }
	| {
			id: string;
			type: 'assistant';
			handoff?: import('./features/chat/parse-handoff-reply').HandoffReply;
			text: string;
			images?: MediaAttachment[];
			pending?: boolean;
			pendingStartedAt?: number;
			activityPhase?: string;
			activityMessage?: string;
			reasoning?: {
				segments?: Array<{ text: string; pending?: boolean }>;
				/** @deprecated Legacy flat reasoning; normalized to segments by helpers. */
				text?: string;
				pending?: boolean;
			};
	  }
	| {
			id: string;
			type: 'tool';
			toolId?: string;
			toolName: string;
			input: unknown;
			output?: string;
			error?: string;
			pending?: boolean;
			startedAt?: number;
			durationMs?: number;
			afterSegment?: number;
	  }
	| { id: string; type: 'status'; text: string; usage?: TokenUsage }
	| {
			id: string;
			type: 'memory';
			memories: MemoryWire[];
	  }
	| { id: string; type: 'error'; text: string }
	| {
			id: string;
			type: 'subagent';
			childSessionId: string;
			purpose: string;
			agentName: string;
			status: 'running' | 'completed' | 'failed' | 'cancelled' | 'pending' | 'incomplete';
			progress: SubagentProgressEntry[];
			summary?: string;
			pending?: boolean;
	  };

export interface ChatTurnPayload {
	text: string;
	displayText?: string;
	images?: ImageAttachment[];
	filePaths?: string[];
	webContexts?: WebContext[];
	reasoningEffort?: string;
	agentMode?: AgentMode;
}

export interface QueuedMessage extends ChatTurnPayload {
	id: string;
}
