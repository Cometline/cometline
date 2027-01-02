<script lang="ts">
	import PersonaMark from '#lib/personas/PersonaMark.svelte';
	import type { FaceExpressionId } from '#lib/personas/face-token.js';
	import type { PersonaView } from '#lib/personas/roster.svelte.js';

	let {
		persona,
		size,
		slot,
		expression,
		active = false
	}: {
		persona: PersonaView;
		size: number;
		/** Keeps this face's motion apart from other faces of the same persona. */
		slot: string;
		expression?: FaceExpressionId;
		active?: boolean;
	} = $props();
</script>

<span
	class={['wizard-face', { image: persona.hasImageAvatar }]}
	style:--wizard-face-size="{size}px"
	aria-hidden="true"
>
	<PersonaMark
		avatarSrc={persona.avatarSrc}
		avatarToken={persona.avatarToken}
		seed="{persona.id}:setup-{slot}"
		animated
		follow
		{active}
		{expression}
	/>
</span>

<style>
	.wizard-face {
		display: block;
		flex: none;
		width: var(--wizard-face-size);
		height: var(--wizard-face-size);
	}

	.image {
		overflow: hidden;
		border-radius: var(--radius-circle);
		background: var(--panel-bg);
	}
</style>
