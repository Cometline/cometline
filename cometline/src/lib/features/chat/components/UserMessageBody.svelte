<script lang="ts">
	import AssistantMarkdown from '#lib/components/AssistantMarkdown.svelte';
	import { parsePastedDisplay } from '#lib/features/composer/rich-composer-paste.js';
	import { personaAvatarCache } from '#lib/personas/avatar-cache.svelte.js';
	import { personaAvatarToken, resolvePersona } from '#lib/personas/index.js';
	import PersonaMark from '#lib/personas/PersonaMark.svelte';
	import { listPersonaChoices, splitPersonaMentions } from '#lib/personas/people.js';
	import { settingsStore } from '#lib/stores/settings.svelte.js';

	let { text }: { text: string } = $props();

	let parts = $derived(parsePastedDisplay(text));
	let choices = $derived(listPersonaChoices(settingsStore.settings.app.personas.custom));
	let mentionParts = $derived(splitPersonaMentions(text, choices));
	let hasPersonaMentions = $derived(mentionParts.some((part) => part.kind === 'persona'));
</script>

{#snippet personaChip(id: string, name: string)}
	{@const resolved = resolvePersona(id, settingsStore.settings.app.personas.custom)}
	<span class="persona-mention-chip">
		<span class="persona-mention-avatar" aria-hidden="true">
			<PersonaMark
				avatarSrc={personaAvatarCache.avatarSrcFor(resolved)}
				avatarToken={personaAvatarToken(
					resolved,
					settingsStore.settings.app.personas.custom
				)}
				seed={id}
			/>
		</span>
		<span>{name}</span>
	</span>
{/snippet}

{#if parts}
	<span class="user-mixed">
		{#each parts as part, index (index)}
			{#if part.kind === 'paste'}
				<span class="pasted-text-chip">{part.label}</span>
			{:else if part.text}
				{#each splitPersonaMentions(part.text, choices) as mention, mentionIndex (mentionIndex)}
					{#if mention.kind === 'persona'}
						{@render personaChip(mention.choice.id, mention.choice.name)}
					{:else}
						{mention.text}
					{/if}
				{/each}
			{/if}
		{/each}
	</span>
{:else if hasPersonaMentions}
	<span class="user-mixed">
		{#each mentionParts as part, index (index)}
			{#if part.kind === 'persona'}
				{@render personaChip(part.choice.id, part.choice.name)}
			{:else}
				{part.text}
			{/if}
		{/each}
	</span>
{:else}
	<AssistantMarkdown source={text} mode="user" />
{/if}

<style>
	.user-mixed {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}

	.pasted-text-chip {
		display: inline-flex;
		max-width: 16rem;
		margin-right: 0.2em;
		padding: 0.1em 0.45em;
		border: 1px solid var(--surface-alpha-28);
		border-radius: var(--radius-6);
		background: var(--surface-alpha-14);
		font-size: 0.92em;
		font-weight: 650;
		line-height: 1.3;
		vertical-align: middle;
		white-space: nowrap;
		user-select: none;
	}

	.persona-mention-chip {
		display: inline-flex;
		align-items: center;
		gap: 0.28em;
		margin: 0 0.12em;
		padding: 0.08em 0.5em 0.08em 0.12em;
		border-radius: var(--radius-pill);
		background: var(--surface-alpha-20);
		color: inherit;
		font-size: 0.92em;
		font-weight: 650;
		line-height: 1.3;
		vertical-align: middle;
		white-space: nowrap;
		user-select: none;
	}

	.persona-mention-avatar {
		display: grid;
		width: 1.15em;
		height: 1.15em;
		overflow: hidden;
		border-radius: var(--radius-4);
	}
</style>
