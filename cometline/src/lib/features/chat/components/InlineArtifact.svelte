<script lang="ts">
	import {
		Check,
		CodeXml,
		Copy,
		Eye,
		Maximize2,
		Minimize2,
		RotateCcw,
		Square
	} from '@lucide/svelte';
	import { ARTIFACT_MAX_HEIGHT, createArtifactFit } from '../artifact-size.js';
	import { artifactDocument } from './artifact-document.js';

	let { title, html }: { title: string; html: string } = $props();
	let panel: HTMLDialogElement;
	let frame = $state<HTMLIFrameElement>();
	let source = $state(false);
	let expanded = $state(false);
	let stopped = $state(false);
	let failed = $state(false);
	let revision = $state(0);
	let copyState = $state<'idle' | 'copied' | 'failed'>('idle');
	const documentHtml = $derived(artifactDocument(html));
	const fit = $derived(createArtifactFit(html, (next) => (height = next)));
	let height = $derived(fit.initial);

	$effect(() => fit.dispose);

	function syncLayout() {
		if (!frame?.contentWindow) return;
		const limit = expanded ? NaN : parseFloat(getComputedStyle(frame).maxHeight);
		frame.contentWindow.postMessage(
			{
				type: 'artifact-layout',
				expanded,
				limit: Number.isFinite(limit) ? Math.min(limit, ARTIFACT_MAX_HEIGHT) : undefined
			},
			'*'
		);
	}

	function resize() {
		// Keep the same frame (and its form values) when moving into the top layer.
		panel.close();
		if (expanded) panel.show();
		else panel.showModal();
		expanded = !expanded;
		fit.rebase();
		syncLayout();
	}

	function receive(event: MessageEvent) {
		if (
			!frame?.contentWindow ||
			event.source !== frame.contentWindow ||
			event.origin !== 'null'
		)
			return;
		const { type } = event.data ?? {};
		if (type === 'artifact-size') {
			// The modal lays out at its own size; keep the inline height for later.
			if (!expanded) fit.receive(event.data);
		} else if (type === 'artifact-error') failed = true;
		else if (type === 'artifact-escape' && expanded) resize();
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

<svelte:window onmessage={receive} onresize={syncLayout} />

<dialog
	open
	bind:this={panel}
	aria-label={title}
	oncancel={(event) => {
		event.preventDefault();
		if (expanded) resize();
	}}
>
	<header class="message-actions">
		<strong {title}>{title}</strong>
		{#if source}
			<button
				class="message-action"
				type="button"
				aria-label="Copy HTML"
				title="Copy HTML"
				onclick={copy}
			>
				{#if copyState === 'copied'}<Check size={15} />{:else}<Copy size={15} />{/if}
			</button>
		{:else if !stopped}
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
		<button
			class="message-action"
			type="button"
			aria-label={expanded ? 'Restore preview' : 'Expand preview'}
			title={expanded ? 'Restore preview' : 'Expand preview'}
			onclick={resize}
		>
			{#if expanded}<Minimize2 size={15} />{:else}<Maximize2 size={15} />{/if}
		</button>
	</header>
	{#if source}
		{#if copyState !== 'idle'}<p role="status">
				{copyState === 'copied'
					? 'HTML copied'
					: 'Could not copy. Select the code to copy it manually.'}
			</p>{/if}
		<pre><code>{html}</code></pre>
	{:else if stopped}
		<button class="dialog-action compact muted run" type="button" onclick={restart}
			>Run preview</button
		>
	{:else if failed}
		<p role="status">The preview hit a script error. Restart it or check the source.</p>
	{/if}
	{#if !stopped}
		{#key revision}
			<iframe
				hidden={source}
				bind:this={frame}
				{title}
				sandbox="allow-scripts"
				referrerpolicy="no-referrer"
				srcdoc={documentHtml}
				onload={syncLayout}
				style:height="{height}px"
			></iframe>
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
	iframe:not([hidden]),
	pre {
		display: block;
		width: 100%;
		max-height: var(--chat-artifact-max-height);
		border: 0;
	}
	dialog:modal :is(iframe, pre) {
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
