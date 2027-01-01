<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		title,
		description,
		actions,
		children,
		hidden = false,
		inline = false,
		subsection = false,
		class: className
	}: {
		title: string;
		description?: string | Snippet;
		actions?: Snippet;
		children?: Snippet;
		hidden?: boolean;
		inline?: boolean;
		subsection?: boolean;
		class?: string;
	} = $props();
</script>

{#snippet heading()}
	{#if subsection}
		<h4>{title}</h4>
	{:else}
		<h3>{title}</h3>
	{/if}
	{#if description}
		<p>
			{#if typeof description === 'string'}{description}{:else}{@render description()}{/if}
		</p>
	{/if}
{/snippet}

<section class={['settings-section', className, { subsection }]} {hidden}>
	<div class="settings-section-heading">
		{#if inline}
			{@render heading()}
		{:else}
			<div>{@render heading()}</div>
		{/if}
		{@render actions?.()}
	</div>
	{@render children?.()}
</section>
