<script lang="ts">
	import PersonaMark from '#lib/personas/PersonaMark.svelte';
	import { faceExpressionForAction, type FaceAction } from '#lib/personas/face-action.js';
	import {
		FACE_COLORS,
		FACE_SHAPES,
		faceToken,
		type FaceColorId,
		type FaceShapeId
	} from '#lib/personas/face-token.js';

	let { live = false }: { live?: boolean } = $props();

	const ACTIONS: FaceAction[] = [
		'idle',
		'thinking',
		'memory',
		'tools',
		'mcp',
		'swirl',
		'composing',
		'speaking',
		'waiting',
		'notify',
		'error',
		'sleep'
	];
	const FACES: [FaceShapeId, FaceColorId][] = [
		['circle', 'orb'],
		['squircle', 'cobalt'],
		['pebble', 'pine'],
		['ghost', 'slate'],
		['triangle', 'amber'],
		['droplet', 'sand']
	];
	let at = $state(0);

	$effect(() => {
		if (!live) return;
		const timer = window.setInterval(() => (at = (at + 1) % ACTIONS.length), 2200);
		return () => window.clearInterval(timer);
	});
</script>

{#snippet mark(shape: FaceShapeId, color: FaceColorId, action: FaceAction, size: number)}
	<span style:width="{size}px" style:height="{size}px">
		<PersonaMark
			avatarSrc=""
			avatarToken={faceToken(shape, 'curious', color)}
			seed={shape}
			animated={live}
			active={live && action !== 'idle' && action !== 'sleep'}
			follow={live}
			expression={faceExpressionForAction(action)}
		/>
	</span>
{/snippet}

<div class="sheet">
	{#if live}
		<p>{ACTIONS[at]}</p>
		<div class="row">
			{#each FACES as [shape, color] (shape)}{@render mark(
					shape,
					color,
					ACTIONS[at]!,
					120
				)}{/each}
		</div>
		<div class="row">
			{#each FACES as [shape, color] (shape)}{@render mark(
					shape,
					color,
					ACTIONS[at]!,
					40
				)}{/each}
		</div>
	{:else}
		<div class="row">
			{#each ACTIONS as action (action)}<p>{action}</p>{/each}
		</div>
		{#each FACES as [shape, color] (shape)}
			<div class="row">
				{#each ACTIONS as action (action)}{@render mark(shape, color, action, 96)}{/each}
			</div>
		{/each}
		<div class="row">
			{#each ACTIONS as action (action)}{@render mark('circle', 'orb', action, 40)}{/each}
		</div>
		<div class="row">
			{#each FACE_SHAPES as shape, i (shape.id)}
				{@render mark(shape.id, FACE_COLORS[i % FACE_COLORS.length]!.id, 'idle', 64)}
			{/each}
		</div>
	{/if}
</div>

<style>
	.sheet {
		display: grid;
		gap: 20px;
		padding: 24px;
		background: #f6f0e4;
		color: #35302b;
	}

	.row {
		display: flex;
		gap: 18px;
		align-items: center;
	}

	p {
		width: 96px;
		margin: 0;
		font:
			italic 14px Georgia,
			serif;
	}
</style>
