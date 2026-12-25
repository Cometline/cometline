<script lang="ts">
	import FaceAvatar from './FaceAvatar.svelte';
	import { resolveAvatarToken, type FaceExpressionId } from './face-token';

	let {
		avatarSrc,
		avatarSrcset,
		sizes,
		avatarToken = '',
		seed = '',
		animated = false,
		active = false,
		follow = false,
		expression = 'calm'
	}: {
		avatarSrc: string;
		avatarSrcset?: string;
		sizes?: string;
		avatarToken?: string;
		seed?: string;
		animated?: boolean;
		active?: boolean;
		follow?: boolean;
		expression?: FaceExpressionId;
	} = $props();

	const spec = $derived(resolveAvatarToken(avatarToken, seed));
</script>

{#if spec.kind === 'face'}
	<FaceAvatar {spec} {seed} {animated} {active} {follow} {expression} />
{:else if spec.kind === 'glyph'}
	<span class="glyph" aria-hidden="true"><span>{spec.glyph}</span></span>
{:else if avatarSrc}
	<img src={avatarSrc} srcset={avatarSrcset} {sizes} alt="" />
{/if}

<style>
	.glyph {
		display: grid;
		width: 100%;
		height: 100%;
		place-items: center;
		container-type: size;
		overflow: hidden;
	}

	.glyph span {
		font-size: 62cqmin;
		line-height: 1;
	}

	img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}
</style>
