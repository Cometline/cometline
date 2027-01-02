<script lang="ts">
	import {
		Check,
		ChevronRight,
		CodeXml,
		Copy,
		Eye,
		Maximize2,
		Minimize2,
		PanelRightOpen,
		RotateCcw,
		Square
	} from '@lucide/svelte';
	import { artifactKey } from '#lib/artifacts/artifact-key.js';
	import ArtifactFrame from '#lib/components/ArtifactFrame.svelte';
	import type { ArtifactFoldController } from '../assistant-stack-props.js';
	import { createArtifactFit } from '../artifact-size.js';

	let {
		title,
		html,
		onOpenInPanel,
		fold
	}: {
		title: string;
		html: string;
		onOpenInPanel?: () => void;
		fold?: ArtifactFoldController;
	} = $props();
	let panel: HTMLDialogElement;
	let source = $state(false);
	let expanded = $state(false);
	let stopped = $state(false);
	let failed = $state(false);
	let revision = $state(0);
	let copyState = $state<'idle' | 'copied' | 'failed'>('idle');
	const fit = $derived(createArtifactFit(html, (next) => (height = next)));
	let height = $derived(fit.initial);

	$effect(() => fit.dispose);

	const key = $derived(artifactKey({ title, html }));
	let localCollapsed = $state(false);
	const collapsed = $derived(!expanded && (fold ? fold.collapsed(key) : localCollapsed));
	const inPanel = $derived(fold?.inPanel(key) ?? false);
	const foldLabel = $derived(collapsed ? 'Expand inline preview' : 'Collapse inline preview');

	function toggleCollapsed() {
		if (fold) fold.toggle(key);
		else localCollapsed = !localCollapsed;
	}

	function resize() {
		// Keep the same frame (and its form values) when moving into the top layer.
		panel.close();
		if (expanded) panel.show();
		else panel.showModal();
		expanded = !expanded;
		fit.rebase();
	}

	function openInPanel() {
		if (expanded) resize();
		onOpenInPanel?.();
	}

	function restart() {
		fit.rebase();
		failed = false;
		stopped = false;
		revision++;
	}

	async function copy() {
		try {
			await navigator.clipboard.writeText(html);
			copyState = 'copied';
		} catch {
			copyState = 'failed';
		}
	}
</script>

<dialog
	open
	class={{ collapsed }}
	bind:this={panel}
	aria-label={title}
	oncancel={(event) => {
		event.preventDefault();
		if (expanded) resize();
	}}
>
	<header class="message-actions">
		{#if expanded}
			<strong {title}>{title}</strong>
		{:else}
			<button
				class="fold"
				type="button"
				aria-label={foldLabel}
				aria-expanded={!collapsed}
				title={`${foldLabel}: ${title}`}
				onclick={toggleCollapsed}
			>
				<ChevronRight size={14} />
				<strong>{title}</strong>
			</button>
		{/if}
		{#if collapsed && inPanel}<span class="in-panel">Open in panel</span>{/if}
		{#if !collapsed && source}
			<button
				class="message-action"
				type="button"
				aria-label="Copy HTML"
				title="Copy HTML"
				onclick={copy}
			>
				{#if copyState === 'copied'}<Check size={15} />{:else}<Copy size={15} />{/if}
			</button>
		{:else if !collapsed && !stopped}
			<button
				class="message-action"
				type="button"
				aria-label="Stop preview"
				title="Stop preview"
				onclick={() => (stopped = true)}><Square size={13} /></button
			>
			<button
				class="message-action"
				type="button"
				aria-label="Restart preview"
				title="Restart preview"
				onclick={restart}><RotateCcw size={15} /></button
			>
		{/if}
		{#if !collapsed}
			<button
				class="message-action"
				type="button"
				aria-label={source ? 'Show preview' : 'View source'}
				title={source ? 'Show preview' : 'View source'}
				onclick={() => {
					source = !source;
					copyState = 'idle';
				}}
			>
				{#if source}<Eye size={16} />{:else}<CodeXml size={16} />{/if}
			</button>
		{/if}
		{#if onOpenInPanel}
			<button
				class="message-action"
				type="button"
				aria-label="Open in workspace panel"
				title="Open in workspace panel"
				onclick={openInPanel}><PanelRightOpen size={16} /></button
			>
		{/if}
		{#if !collapsed}
			<button
				class="message-action"
				type="button"
				aria-label={expanded ? 'Restore preview' : 'Expand preview'}
				title={expanded ? 'Restore preview' : 'Expand preview'}
				onclick={resize}
			>
				{#if expanded}<Minimize2 size={15} />{:else}<Maximize2 size={15} />{/if}
			</button>
		{/if}
	</header>
	{#if !collapsed && source}
		{#if copyState !== 'idle'}<p role="status">
				{copyState === 'copied'
					? 'HTML copied'
					: 'Could not copy. Select the code to copy it manually.'}
			</p>{/if}
		<pre><code>{html}</code></pre>
	{:else if !collapsed && stopped}
		<button class="dialog-action compact muted run" type="button" onclick={restart}
			>Run preview</button
		>
	{:else if !collapsed && failed}
		<p role="status">The preview hit a script error. Restart it or check the source.</p>
	{/if}
	<!-- Collapsing only hides the frame, so its interactive state survives. -->
	{#if !stopped}
		{#key revision}
			<ArtifactFrame
				{title}
				{html}
				{expanded}
				{height}
				hidden={source || collapsed}
				onSize={(data) => {
					// The modal lays out at its own size; keep the inline height for later.
					if (!expanded) fit.receive(data);
				}}
				onError={() => (failed = true)}
				onEscape={() => {
					if (expanded) resize();
				}}
			/>
		{/key}
	{/if}
</dialog>

<style>
	dialog {
		position: static;
		align-self: stretch;
		box-sizing: border-box;
		width: 100%;
		min-width: 0;
		max-width: 100%;
		margin: 0;
		padding: 0;
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-card);
		overflow: hidden;
		color: var(--text-main);
		background: var(--panel-bg);
	}
	dialog:modal {
		position: fixed;
		inset: 0;
		margin: auto;
		width: 94vw;
		height: 90dvh;
		display: flex;
		flex-direction: column;
		box-shadow: var(--shadow-card);
	}
	dialog::backdrop {
		background: var(--overlay-scrim);
	}
	header {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		padding: var(--space-6) var(--space-8) var(--space-6) var(--space-14);
		background: var(--app-bg);
		border-bottom: 1px solid var(--border-soft);
	}
	.collapsed header {
		border-bottom: 0;
	}
	.fold {
		display: flex;
		flex: 1;
		align-items: center;
		gap: var(--space-4);
		min-width: 0;
		min-height: 28px;
		margin-left: calc(-1 * var(--space-6));
		text-align: left;
	}
	.fold :global(svg) {
		flex-shrink: 0;
		color: var(--text-soft);
		transition: transform var(--duration-fast) var(--ease-smooth);
	}
	.fold[aria-expanded='true'] :global(svg) {
		transform: rotate(90deg);
	}
	.in-panel {
		flex-shrink: 0;
		margin-inline: var(--space-6);
		font-size: 11px;
		color: var(--text-muted);
	}
	strong {
		flex: 1;
		white-space: nowrap;
		text-overflow: ellipsis;
		overflow: hidden;
		font-size: 13px;
		font-weight: 550;
	}
	.message-actions .message-action {
		flex-shrink: 0;
		justify-content: center;
		min-height: 28px;
	}
	.run {
		display: block;
		margin: var(--space-16) auto;
	}
	pre {
		display: block;
		width: 100%;
		max-height: var(--chat-artifact-max-height);
		border: 0;
	}
	dialog:modal pre {
		flex: 1;
		min-height: 0;
		max-height: none;
	}
	pre {
		padding: var(--space-14);
		font-size: 12px;
		white-space: pre-wrap;
		overflow: auto;
		overflow-wrap: anywhere;
		user-select: text;
	}
	p {
		padding: var(--space-8) var(--space-14);
		font-size: 12px;
		color: var(--text-muted);
	}
</style>
