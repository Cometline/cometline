<script lang="ts">
	import ArtifactFrame from '#lib/components/ArtifactFrame.svelte';

	let {
		title,
		html,
		onFocus,
		onShortcut
	}: {
		title: string;
		html: string;
		onFocus: () => void;
		onShortcut: (event: KeyboardEvent) => void;
	} = $props();

	let failed = $state(false);
	let revision = $state(0);

	function restart() {
		failed = false;
		revision++;
	}
</script>

<section class="artifact-surface" aria-label={title}>
	{#if failed}
		<p role="status">
			The preview hit a script error.
			<button class="dialog-action compact muted" type="button" onclick={restart}
				>Restart preview</button
			>
		</p>
	{/if}
	{#key revision}
		<ArtifactFrame
			{title}
			{html}
			fill
			{onFocus}
			onKey={onShortcut}
			onError={() => (failed = true)}
		/>
	{/key}
</section>

<style>
	.artifact-surface {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 0;
		min-width: 0;
		background: var(--panel-bg);
	}

	p {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-8);
		padding: var(--space-8) var(--space-14);
		border-bottom: 1px solid var(--border-soft);
		font-size: 12px;
		color: var(--text-muted);
	}
</style>
