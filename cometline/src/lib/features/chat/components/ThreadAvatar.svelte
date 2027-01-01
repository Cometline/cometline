<script lang="ts">
	import ModelPicker from '#lib/features/composer/components/ModelPicker.svelte';
	import { DEFAULT_FACE_EXPRESSION } from '#lib/personas/face-action.js';
	import PersonaMark from '#lib/personas/PersonaMark.svelte';
	import { resolveAvatarToken, type FaceExpressionId } from '#lib/personas/face-token.js';

	let {
		variant,
		avatarSrc,
		avatarToken = '',
		seed = '',
		active = false,
		flightHidden = false,
		flightTarget,
		expression = DEFAULT_FACE_EXPRESSION
	}: {
		variant: 'avatar' | 'gutter';
		avatarSrc: string;
		avatarToken?: string;
		seed?: string;
		active?: boolean;
		flightHidden?: boolean;
		flightTarget?: string;
		expression?: FaceExpressionId;
	} = $props();

	const face = $derived(resolveAvatarToken(avatarToken, seed).kind !== 'image');
</script>

{#if variant === 'avatar'}
	<div
		class={['avatar-mini', { face }]}
		data-flight-target={flightTarget}
		style:visibility={flightHidden ? 'hidden' : undefined}
	>
		<PersonaMark
			{avatarSrc}
			{avatarToken}
			{seed}
			{active}
			{expression}
			animated={!flightHidden && face}
			follow={!flightHidden && face}
		/>
		<ModelPicker avatar />
	</div>
{:else}
	<div class="avatar-gutter" aria-hidden="true"></div>
{/if}

<style>
	.avatar-mini,
	.avatar-gutter {
		flex: 0 0 auto;
		width: var(--chat-avatar-size);
		height: var(--chat-avatar-size);
	}

	.avatar-mini {
		position: relative;
		aspect-ratio: 1;
	}

	.avatar-mini:not(.face) {
		border-radius: var(--radius-circle);
		background: linear-gradient(145deg, var(--panel-bg), var(--color-eef2f6));
		box-shadow: 0 5px 14px var(--ink-alpha-6);
		overflow: hidden;
	}

	@media (min-width: 1024px) {
		.avatar-mini:not(.face) {
			box-shadow: 0 6px 18px var(--ink-alpha-8);
		}
	}
</style>
