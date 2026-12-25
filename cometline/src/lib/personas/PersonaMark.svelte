<script lang="ts">
	import FaceAvatar from './FaceAvatar.svelte';
	import { resolveAvatarToken } from './face-token';

	let {
		avatarSrc,
		avatarSrcset,
		avatarToken = '',
		seed = '',
		follow = false
	}: {
		avatarSrc: string;
		avatarSrcset?: string;
		avatarToken?: string;
		seed?: string;
		follow?: boolean;
	} = $props();

	const spec = $derived(resolveAvatarToken(avatarToken, seed));
</script>

{#if spec.kind === 'face'}
	<FaceAvatar {spec} {seed} {follow} />
{:else if spec.kind === 'glyph'}
	<span class="glyph">{spec.glyph}</span>
{:else}
	<img src={avatarSrc} srcset={avatarSrcset} alt="" />
{/if}

<style>
	.glyph {
		display: grid;
		width: 100%;
		height: 100%;
		place-items: center;
		font-size: 0.62em;
		line-height: 1;
	}

	img,
	:global(.face) {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}
</style>
