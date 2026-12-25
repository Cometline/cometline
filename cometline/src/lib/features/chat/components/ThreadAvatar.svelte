<script lang="ts">
	import FaceAvatar from '#lib/personas/FaceAvatar.svelte';
	import { resolveAvatarToken } from '#lib/personas/face-token.js';

	let {
		variant,
		avatarSrc,
		avatarSrcset,
		avatarToken = '',
		seed = '',
		follow = false,
		flightHidden = false,
		flightTarget
	}: {
		variant: 'avatar' | 'gutter';
		avatarSrc: string;
		avatarSrcset?: string;
		avatarToken?: string;
		seed?: string;
		follow?: boolean;
		flightHidden?: boolean;
		flightTarget?: string;
	} = $props();

	const spec = $derived(resolveAvatarToken(avatarToken, seed));
</script>

{#if variant === 'avatar'}
	<div
		class="avatar-mini"
		class:avatar-flight-hidden={flightHidden}
		data-flight-target={flightTarget}
		style:visibility={flightHidden ? 'hidden' : undefined}
	>
		{#if spec.kind === 'face'}
			<FaceAvatar {spec} {seed} {follow} />
		{:else if spec.kind === 'glyph'}
			<span class="glyph">{spec.glyph}</span>
		{:else}
			<img
				src={avatarSrc}
				srcset={avatarSrcset}
				sizes="(min-width: 1280px) 48px, (min-width: 1024px) 44px, (min-width: 768px) 40px, 36px"
				alt=""
			/>
		{/if}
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
		border-radius: 50%;
		border: 1px solid var(--color-9ca3af);
		background: linear-gradient(145deg, var(--panel-bg), var(--color-eef2f6));
		box-shadow: 0 5px 14px rgba(15, 23, 42, 0.06);
		overflow: hidden;
	}

	@media (min-width: 1024px) {
		.avatar-mini {
			box-shadow: 0 6px 18px rgba(15, 23, 42, 0.08);
		}
	}

	.avatar-mini img,
	.avatar-mini :global(.face) {
		width: 100%;
		height: 100%;
		object-fit: cover;
		border-radius: 50%;
		display: block;
	}

	.glyph {
		display: grid;
		width: 100%;
		height: 100%;
		place-items: center;
		font-size: 0.62em;
		line-height: 1;
	}

	.avatar-flight-hidden {
		visibility: hidden;
	}
</style>
