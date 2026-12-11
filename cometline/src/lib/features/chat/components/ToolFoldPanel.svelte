<script lang="ts">
	import { slide } from 'svelte/transition';
	import {
		Terminal,
		ChevronDown,
		LoaderCircle,
		TriangleAlert,
		CircleCheck
	} from '@lucide/svelte';
	import type { ChatItem } from '#lib/stores/chat.svelte.js';
	import JobProposeCard from '#lib/features/chat/components/JobProposeCard.svelte';
	import { parseJobProposal } from '#lib/features/jobs/parse-job-proposal.js';
	import {
		dismissJobProposal,
		getJobProposalDismissal,
		isJobProposalDismissed,
		jobProposalDismissalSummary,
		type JobProposalDismissAction
	} from '#lib/features/jobs/job-proposal-dismissals.js';
	import type { ChatTurnPayload } from '#lib/actions/start-chat.js';
	import type { JobResource } from '#lib/client/cometmind.js';
	import EditDiffBlock from '#lib/features/chat/components/EditDiffBlock.svelte';
	import AskUserCard from '#lib/features/chat/components/AskUserCard.svelte';
	import TodoCard from '#lib/features/chat/components/TodoCard.svelte';
	import { parseAskUser, parseTodos } from '#lib/features/chat/parse-ask-user.js';
	import {
		looksLikeDiffArtifact,
		parseEditDiff,
		shouldRenderEditDiff
	} from '#lib/tools/parse-edit-diff.js';

	const FOLD_IN = { duration: 180 };

	let {
		item,
		label,
		expanded,
		onToggle,
		nested = false,
		contentOnly = false,
		toggleDisabled = false,
		sessionId = '',
		onNotifyAgent,
		onStartJob
	}: {
		item: Extract<ChatItem, { type: 'tool' }>;
		label: string;
		expanded: boolean;
		onToggle: () => void;
		nested?: boolean;
		contentOnly?: boolean;
		toggleDisabled?: boolean;
		sessionId?: string;
		onNotifyAgent?: (payload: ChatTurnPayload) => void | Promise<void>;
		onStartJob?: (job: JobResource) => void | Promise<void>;
	} = $props();

	const isProposeJob = $derived(item.toolName === 'propose_job');
	const askUser = $derived(
		item.toolName === 'ask_user' && !item.error ? parseAskUser(item.input, item.id) : null
	);
	const todos = $derived(
		item.toolName === 'update_todos' && !item.pending && !item.error
			? parseTodos(typeof item.output === 'string' ? item.output : '')
			: []
	);
	const jobProposal = $derived(
		isProposeJob && !item.pending && !item.error
			? parseJobProposal(item.input, item.output)
			: null
	);
	const editDiff = $derived.by(() => {
		if (item.pending || item.error) return null;
		const output = typeof item.output === 'string' ? item.output : '';
		if (shouldRenderEditDiff(item.toolName, output)) {
			const parsed = parseEditDiff(output);
			if (parsed) return parsed;
		}
		if (typeof item.input === 'string' && looksLikeDiffArtifact(item.input)) {
			return parseEditDiff(item.input);
		}
		return null;
	});
	const editInputSummary = $derived.by(() => {
		if (!editDiff) return '';
		if (editDiff.path) return `path: ${editDiff.path}`;
		const input = item.input;
		if (input && typeof input === 'object' && input !== null && 'path' in input) {
			const path = (input as { path?: unknown }).path;
			if (typeof path === 'string' && path.trim()) return `path: ${path.trim()}`;
		}
		return '';
	});

	let dismissRevision = $state(0);
	const proposalDismissed = $derived.by(() => {
		void dismissRevision;
		return Boolean(jobProposal && sessionId && isJobProposalDismissed(sessionId, jobProposal));
	});
	const proposalDismissal = $derived.by(() => {
		void dismissRevision;
		return jobProposal && sessionId ? getJobProposalDismissal(sessionId, jobProposal) : null;
	});

	function handleProposalDismiss(action: JobProposalDismissAction, jobId?: string) {
		if (!jobProposal || !sessionId) return;
		dismissJobProposal(sessionId, jobProposal, { action, jobId });
		dismissRevision++;
		if (expanded) onToggle();
	}

	function formatToolInput(input: unknown) {
		if (input == null) return '';
		if (typeof input === 'string') {
			// Don't dump DiffArtifact blobs as "input" when we already render them.
			if (looksLikeDiffArtifact(input)) return '';
			return input.trim();
		}
		try {
			return JSON.stringify(input, null, 2);
		} catch {
			return String(input);
		}
	}
</script>

<div
	class="fold-panel tool-fold-panel"
	class:error={!!item.error}
	class:nested
	class:content-only={contentOnly}
	class:expanded={expanded && !toggleDisabled}
>
	{#if !contentOnly}
		<button
			type="button"
			class="fold-toggle tool-fold-toggle"
			aria-expanded={expanded && !toggleDisabled}
			disabled={toggleDisabled}
			onclick={onToggle}
		>
			<Terminal size={13} />
			<span>{label}</span>
			{#if item.pending}
				<LoaderCircle size={12} class="spin" />
			{:else if item.error}
				<TriangleAlert size={12} />
			{:else}
				<CircleCheck size={12} />
			{/if}
			<ChevronDown size={13} class={expanded && !toggleDisabled ? 'expanded' : ''} />
		</button>
	{/if}
	{#if expanded && !toggleDisabled}
		<div class="fold-body tool-output-body" transition:slide={FOLD_IN}>
			{#if askUser && sessionId}
				<AskUserCard request={askUser} {sessionId} answered={!item.pending && !item.error} />
			{:else if todos.length > 0}
				<TodoCard {todos} />
			{:else if jobProposal && sessionId && !proposalDismissed}
				<JobProposeCard
					proposal={jobProposal}
					{sessionId}
					{onNotifyAgent}
					{onStartJob}
					onDismiss={handleProposalDismiss}
				/>
			{:else if jobProposal && proposalDismissal}
				<p class="proposal-dismissed">{jobProposalDismissalSummary(proposalDismissal)}</p>
			{:else if editInputSummary}
				<pre class="tool-input-text scrollbar-none">{editInputSummary}</pre>
			{:else if !editDiff && formatToolInput(item.input)}
				<pre class="tool-input-text scrollbar-none">{formatToolInput(item.input)}</pre>
			{/if}
			{#if item.error}
				<pre class="tool-error-text scrollbar-none">{item.error}</pre>
			{:else if editDiff}
				<EditDiffBlock diff={editDiff} />
			{:else if !jobProposal && item.output}
				<pre class="scrollbar-none">{item.output}</pre>
			{/if}
			{#if item.pending && !item.output && !item.error}
				<pre class="scrollbar-none">Running…</pre>
			{/if}
		</div>
	{/if}
</div>

<style>
	.fold-panel.nested {
		align-self: flex-start;
		width: fit-content;
		max-width: 100%;
		min-width: 0;
	}

	.fold-panel.nested .fold-toggle {
		align-self: flex-start;
		width: auto;
		max-width: 100%;
	}

	.fold-panel.nested.expanded {
		align-self: stretch;
		width: 100%;
	}

	.fold-panel.nested .tool-output-body,
	.fold-panel.content-only .tool-output-body {
		margin-top: 0;
	}

	.tool-fold-panel.error .tool-fold-toggle {
		border-color: rgba(239, 68, 68, 0.35);
		color: var(--color-b91c1c);
	}

	.tool-input-text {
		margin: 0 0 8px;
		font-size: 11px;
		color: var(--text-muted);
		white-space: pre-wrap;
		word-break: break-word;
	}

	.tool-output-body {
		margin-top: 8px;
		border: 1px solid var(--border-soft);
		background: rgba(15, 23, 42, 0.03);
		border-radius: 10px;
		padding: 8px 10px;
		color: var(--text-muted);
	}

	.tool-output-body :global(.edit-diff) {
		color: var(--text-primary, var(--text));
	}

	.tool-output-body pre {
		margin: 0;
		font-size: 12px;
		line-height: 1.5;
		font-family: inherit;
		white-space: pre-wrap;
		word-break: normal;
		overflow-wrap: break-word;
		max-height: 220px;
		overflow: auto;
	}

	.tool-output-body :global(.edit-diff-body) {
		max-height: 280px;
		font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
		white-space: pre;
	}

	.tool-output-body pre + pre {
		margin-top: 8px;
		padding-top: 8px;
		border-top: 1px solid var(--border-soft);
	}

	.tool-error-text {
		color: var(--status-error);
	}

	.proposal-dismissed {
		margin: 0;
		font-size: 12px;
		color: var(--text-muted);
	}
</style>
