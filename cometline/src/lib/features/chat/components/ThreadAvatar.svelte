<script lang="ts">
	import { DEFAULT_FACE_EXPRESSION } from '#lib/personas/face-action.js';
	import PersonaMark from '#lib/personas/PersonaMark.svelte';
	import { resolveAvatarToken, type FaceExpressionId } from '#lib/personas/face-token.js';

	let {
		variant,
		avatarSrc,
		avatarSrcset,
		avatarToken = '',
		seed = '',
		active = false,
		flightHidden = false,
		flightTarget,
		expression = DEFAULT_FACE_EXPRESSION
	}: {
		variant: 'avatar' | 'gutter';
		avatarSrc: string;
		avatarSrcset?: string;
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
			{avatarSrcset}
			{avatarToken}
			{seed}
			{active}
			{expression}
			animated={!flightHidden && face}
			follow={!flightHidden && face}
			sizes="(min-width: 1280px) 48px, (min-width: 1024px) 44px, (min-width: 768px) 40px, 36px"
		/>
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
		aspect-ratio: 1;
	}

	.avatar-mini:not(.face) {
		border-radius: 50%;
		background: linear-gradient(145deg, var(--panel-bg), var(--color-eef2f6));
		box-shadow: 0 5px 14px rgba(15, 23, 42, 0.06);
		overflow: hidden;
	}

	@media (min-width: 1024px) {
		.avatar-mini:not(.face) {
			box-shadow: 0 6px 18px rgba(15, 23, 42, 0.08);
		}
	}
</style>
