import type { ChatItem } from '#lib/stores/chat.svelte.js';
import { toggleExpanded, toggleMapOverride } from './thread-fold';
import { isJobProposalDismissed } from '#lib/features/jobs/job-proposal-dismissals.js';
import { recognizeTool, toolJobProposal } from './special-tools';

export interface FoldControllerDeps {
	getSessionId: () => string;
	getIsSessionSynced: () => boolean;
	getItems: () => readonly ChatItem[];
}

export function createFoldController(deps: FoldControllerDeps) {
	let thinkingOverrides = $state(new Map<string, boolean>());
	let activityGroupOverrides = $state(new Map<string, boolean>());
	let expandedToolOutput = $state(new Set<string>());
	let proposeJobAutoExpanded = $state(new Set<string>());
	let expandedMemoryInThinking = $state(new Set<string>());
	let subagentFold = $state(new Map<string, boolean>());

	function thinkingExpanded(segmentKey: string) {
		return thinkingOverrides.get(segmentKey) ?? false;
	}

	function toggleThinking(segmentKey: string) {
		thinkingOverrides = toggleMapOverride(
			thinkingOverrides,
			segmentKey,
			thinkingExpanded(segmentKey)
		);
	}

	function activityGroupExpanded(assistantId: string, expandedByDefault: boolean) {
		return activityGroupOverrides.get(assistantId) ?? expandedByDefault;
	}

	function toggleActivityGroup(assistantId: string, expandedByDefault: boolean) {
		activityGroupOverrides = toggleMapOverride(
			activityGroupOverrides,
			assistantId,
			activityGroupExpanded(assistantId, expandedByDefault)
		);
	}

	function memoryInThinkingExpanded(segmentKey: string) {
		return expandedMemoryInThinking.has(segmentKey);
	}

	function toggleMemoryInThinking(segmentKey: string) {
		expandedMemoryInThinking = toggleExpanded(expandedMemoryInThinking, segmentKey);
	}

	function subagentExpanded(id: string) {
		const override = subagentFold.get(id);
		if (override !== undefined) return override;
		return false;
	}

	function toggleSubagent(id: string) {
		subagentFold = toggleMapOverride(subagentFold, id, subagentExpanded(id));
	}

	function toolOutputExpanded(item: Extract<ChatItem, { type: 'tool' }>) {
		return expandedToolOutput.has(item.id);
	}

	function toggleToolOutput(id: string) {
		expandedToolOutput = toggleExpanded(expandedToolOutput, id);
	}

	$effect(() => {
		if (!deps.getIsSessionSynced()) return;
		const items = deps.getItems();
		const sessionId = deps.getSessionId();
		let nextExpanded: Set<string> | null = null;
		let nextAutoExpanded: Set<string> | null = null;
		for (const item of items) {
			if (item.type !== 'tool' || proposeJobAutoExpanded.has(item.id)) continue;
			if (recognizeTool(item)?.kind !== 'job-proposal') continue;
			nextAutoExpanded ??= new Set(proposeJobAutoExpanded);
			nextAutoExpanded.add(item.id);
			const proposal = toolJobProposal(item);
			if (proposal && sessionId && isJobProposalDismissed(sessionId, proposal)) {
				continue;
			}
			if (!expandedToolOutput.has(item.id)) {
				nextExpanded ??= new Set(expandedToolOutput);
				nextExpanded.add(item.id);
			}
		}
		if (nextAutoExpanded) proposeJobAutoExpanded = nextAutoExpanded;
		if (nextExpanded) expandedToolOutput = nextExpanded;
	});

	return {
		get thinkingOverrides() {
			return thinkingOverrides;
		},
		get activityGroupOverrides() {
			return activityGroupOverrides;
		},
		get expandedToolOutput() {
			return expandedToolOutput;
		},
		get expandedMemoryInThinking() {
			return expandedMemoryInThinking;
		},
		get subagentFold() {
			return subagentFold;
		},
		thinkingExpanded,
		toggleThinking,
		activityGroupExpanded,
		toggleActivityGroup,
		memoryInThinkingExpanded,
		toggleMemoryInThinking,
		subagentExpanded,
		toggleSubagent,
		toolOutputExpanded,
		toggleToolOutput
	};
}
