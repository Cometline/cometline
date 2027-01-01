<script lang="ts">
	import { materialIconUrlForPath } from '#lib/features/workspace/material-file-icon.js';

	let {
		path,
		size = 16,
		alt = ''
	}: {
		path: string;
		size?: number;
		alt?: string;
	} = $props();

	const src = $derived(materialIconUrlForPath(path));
</script>

{#if src}
	<img
		class="file-type-icon"
		{src}
		{alt}
		width={size}
		height={size}
		style:width="{size}px"
		style:height="{size}px"
		draggable="false"
	/>
{:else}
	<span
		class="file-type-icon-fallback"
		style:width="{size}px"
		style:height="{size}px"
		aria-hidden="true"
	></span>
{/if}

<style>
	.file-type-icon {
		display: block;
		flex: 0 0 auto;
		object-fit: contain;
		image-rendering: auto;
		user-select: none;
		pointer-events: none;
	}

	.file-type-icon-fallback {
		display: block;
		flex: 0 0 auto;
		border-radius: var(--radius-3);
		background: color-mix(in srgb, var(--text-muted) 18%, transparent);
	}
</style>
