import type { ChatTurnPayload } from '#lib/types.js';
import type { JobResource } from '#lib/client/cometmind.js';
import type { InlinePreview, ToolChatItem } from './special-tools';

export interface AssistantStackFoldController {
	thinkingExpanded: (segmentKey: string) => boolean;
	toggleThinking: (segmentKey: string) => void;
	activityGroupExpanded: (assistantId: string, expandedByDefault: boolean) => boolean;
	toggleActivityGroup: (assistantId: string, expandedByDefault: boolean) => void;
	memoryInThinkingExpanded: (segmentKey: string) => boolean;
	toggleMemoryInThinking: (segmentKey: string) => void;
	toolOutputExpanded: (tool: ToolChatItem) => boolean;
	toggleToolOutput: (id: string) => void;
	subagentExpanded: (id: string) => boolean;
	toggleSubagent: (id: string) => void;
}

export interface ArtifactFoldController {
	collapsed: (key: string) => boolean;
	inPanel: (key: string) => boolean;
	toggle: (key: string) => void;
}

export interface AssistantStackContext {
	sessionId: string;
	now: number;
	heroGlowColor: string;
	copiedId: string | null;
	fold: AssistantStackFoldController;
	toolFoldLabel: (tool: ToolChatItem) => string;
	onCopyMessage: (id: string, text: string) => void | Promise<void>;
	onNotifyAgent?: (payload: ChatTurnPayload) => void | Promise<void>;
	onStartJob?: (job: JobResource) => void | Promise<void>;
	/** Absent where no workspace panel exists. */
	onOpenArtifact?: (artifact: InlinePreview) => void;
	artifactFold?: ArtifactFoldController;
}
