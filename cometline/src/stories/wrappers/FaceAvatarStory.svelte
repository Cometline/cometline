<script lang="ts">
	import PersonaMark from '#lib/personas/PersonaMark.svelte';
	import { BUILTIN_PERSONAS, builtinPersonaFaceToken } from '#lib/personas/builtins.js';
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
	const BOTS = BUILTIN_PERSONAS.map((persona) => ({
		id: persona.id,
		label: persona.label,
		token: builtinPersonaFaceToken(persona.id),
		src: '',
		srcset: undefined
	}));
	let at = $state(0);

	$effect(() => {
		if (!live) return;
		const timer = window.setInterval(() => (at = (at + 1) % ACTIONS.length), 2200);
		return () => window.clearInterval(timer);
	});
</script>

{#snippet mark(
	shape: FaceShapeId,
	color: FaceColorId,
	action: FaceAction,
	size: number,
	token = faceToken(shape, 'curious', color),
	src = '',
	srcset: string | undefined = undefined,
	seed: string = shape
)}
	<span style:width="{size}px" style:height="{size}px">
		<PersonaMark
			avatarSrc={src}
			avatarSrcset={srcset}
			avatarToken={token}
			{seed}
			animated={live}
			active={live && action !== 'idle' && action !== 'sleep'}
			follow={live}
			expression={faceExpressionForAction(action)}
		/>
	</span>
{/snippet}

<div class="sheet">
	<section>
		<h2>Bots</h2>
		<div class="row">
			{#each BOTS as bot (bot.id)}
				<figure>
					{@render mark(
						'circle',
						'orb',
						live ? ACTIONS[at]! : 'idle',
						96,
						bot.token,
						bot.src,
						bot.srcset,
						bot.id
					)}
					<figcaption>{bot.label}</figcaption>
				</figure>
			{/each}
		</div>
		<div class="row">
			{#each BOTS as bot (bot.id)}
				<figure>
					{@render mark(
						'circle',
						'orb',
						'idle',
						32,
						bot.token,
						bot.src,
						bot.srcset,
						`${bot.id}:chat`
					)}
					<figcaption>{bot.label} 32</figcaption>
				</figure>
			{/each}
		</div>
		{#if !live}
			{#each BOTS as bot (bot.id)}
				<div class="row">
					{#each ACTIONS as action (action)}
						<figure>
							{@render mark(
								'circle',
								'orb',
								action,
								72,
								bot.token,
								bot.src,
								bot.srcset,
								`${bot.id}:${action}`
							)}
							<figcaption>{bot.label} {action}</figcaption>
						</figure>
					{/each}
				</div>
			{/each}
		{/if}
	</section>

	{#if live}
		<p>{ACTIONS[at]}</p>
		<div class="row">
			{#each FACE_SHAPES as shape, i (shape.id)}
				{@render mark(shape.id, FACE_COLORS[i % FACE_COLORS.length]!.id, ACTIONS[at]!, 96)}
			{/each}
		</div>
		<div class="row">
			{#each FACE_SHAPES as shape, i (shape.id)}
				{@render mark(shape.id, FACE_COLORS[i % FACE_COLORS.length]!.id, ACTIONS[at]!, 40)}
			{/each}
		</div>
	{:else}
		<div class="row labels">
			{#each ACTIONS as action (action)}<p>{action}</p>{/each}
		</div>
		{#each FACE_SHAPES as shape, i (shape.id)}
			<div class="row">
				{#each ACTIONS as action (action)}
					{@render mark(shape.id, FACE_COLORS[i % FACE_COLORS.length]!.id, action, 72)}
				{/each}
			</div>
		{/each}
		<div class="row">
			{#each ACTIONS as action (action)}{@render mark('circle', 'cobalt', action, 40)}{/each}
		</div>
	{/if}
</div>

<style>
	.sheet {
		display: grid;
		gap: 20px;
		padding: 24px;
		background: var(--app-bg, #f6f0e4);
		color: var(--text, #35302b);
	}

	h2,
	figcaption,
	p {
		margin: 0;
		font:
			italic 13px Georgia,
			serif;
	}

	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 14px;
		align-items: center;
	}

	.labels p,
	.row > span {
		width: 72px;
	}

	figure {
		display: grid;
		justify-items: center;
		gap: 6px;
		margin: 0;
	}
</style>
