<script lang="ts">
	import SlashCommandMenu from '#lib/features/composer/components/SlashCommandMenu.svelte';
	import type { createComposerPersonasController } from '#lib/features/composer/composer-personas.svelte.js';

	type PersonasController = ReturnType<typeof createComposerPersonasController>;

	let {
		personas,
		menuRef = $bindable<HTMLDivElement | null>(null)
	}: {
		personas: PersonasController;
		menuRef?: HTMLDivElement | null;
	} = $props();
</script>

{#if personas.personaMenuOpen}
	<SlashCommandMenu ariaLabel="People" class="mention-menu" bind:menuRef>
		{#if personas.personaChoices.length === 0}
			<p class="skill-command-empty">No matching people.</p>
		{:else}
			{#each personas.personaChoices as item, index (item.id)}
				<button
					type="button"
					class={[
						'skill-command-option mention-option',
						{ highlighted: index === personas.personaHighlight }
					]}
					data-persona-index={index}
					role="option"
					aria-selected={index === personas.personaHighlight}
					onpointerenter={() => (personas.personaHighlight = index)}
					onpointerdown={(e) => {
						e.preventDefault();
						personas.selectPersona(item.name);
					}}
				>
					<span class="mention-path">{item.name}</span>
				</button>
			{/each}
		{/if}
	</SlashCommandMenu>
{/if}
