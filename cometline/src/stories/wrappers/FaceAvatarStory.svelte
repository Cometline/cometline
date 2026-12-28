<script lang="ts">
	import PersonaMark from '#lib/personas/PersonaMark.svelte';
	import {
		BUILTIN_PERSONAS,
		builtinPersonaAvatarSrc,
		builtinFaceToken
	} from '#lib/personas/builtins.js';
	import {
		FACE_ACTIONS as ACTIONS,
		faceExpressionForAction,
		type FaceAction
	} from '#lib/personas/face-action.js';
	import {
		FACE_INK,
		FACE_COLORS,
		FACE_SHAPES,
		faceToken,
		type FaceColorId,
		type FaceShapeId
	} from '#lib/personas/face-token.js';

	let {
		live = false,
		page
	}: { live?: boolean; page?: 'roster' | 'actions' | 'mcp' | 'reference' } = $props();
	const BOTS = BUILTIN_PERSONAS.map((bot) => ({ ...bot, token: builtinFaceToken(bot.id) }));
	let at = $state(0);

	$effect(() => {
		if (!live || page) return;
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
	seed: string = shape
)}
	<span style:width="{size}px" style:height="{size}px">
		<PersonaMark
			avatarSrc=""
			avatarToken={token}
			{seed}
			animated={live}
			active={live && action !== 'idle' && action !== 'sleep'}
			follow={live && !page}
			expression={faceExpressionForAction(action)}
		/>
	</span>
{/snippet}

{#snippet sample(bot: (typeof BOTS)[number], action: FaceAction, size: number, before = false)}
	<div class="sample" class:before>
		{@render mark(
			'circle',
			'cobalt',
			action,
			size,
			bot.token,
			`${page}-${bot.id}-${action}-${size}-${before}`
		)}
		{#if before}
			<!-- Story-only reconstruction of the three pulsing dev link marks. -->
			<svg
				aria-hidden="true"
				viewBox="0 0 32 32"
				stroke={FACE_INK}
				stroke-linecap="round"
				stroke-width="1.3"
			>
				<path d="M24.9 7.65 L27.9 8.75" /><path d="M26 16 H30.4" /><path
					d="M24.9 24.35 L27.9 23.25"
				/>
			</svg>
		{/if}
	</div>
{/snippet}
{#if page}
	<article>
		<header>Cometline · Persona study / {page}</header>
		{#if page === 'actions'}
			<div class="matrix" style:--columns={ACTIONS.length + 1}>
				<div></div>
				{#each ACTIONS as action (action)}<strong>{action}</strong>{/each}
				{#each BOTS as bot (bot.id)}<strong>{bot.label}</strong>
					{#each ACTIONS as action (action)}<figure>
							{@render sample(bot, action, 64)}{@render sample(bot, action, 32)}
						</figure>{/each}
				{/each}
			</div>
		{:else}
			<div class="cards">
				{#each BOTS as bot (bot.id)}
					{#if page !== 'reference' || bot.id !== 'orb'}
						<figure>
							<h3>{bot.label}</h3>
							<div class="pair">
								{#if page === 'reference'}<img
										src={builtinPersonaAvatarSrc(bot.id)}
										alt={bot.label}
										width="160"
										height="160"
									/>{/if}
								{#each page === 'mcp' ? [true, false] : [false] as before (before)}
									{@const action = page === 'mcp' ? 'mcp' : 'idle'}
									<figure>
										{@render sample(
											bot,
											action,
											page === 'reference' ? 160 : 128,
											before
										)}
										{@render sample(bot, action, 32, before)}
										<figcaption>
											{page === 'mcp'
												? before
													? 'Before · lines'
													: 'After · wrench'
												: bot.token}
										</figcaption>
									</figure>
								{/each}
							</div>
						</figure>
					{/if}
				{/each}
			</div>
		{/if}
		<footer>
			{page === 'actions'
				? '64 + 32 px · Check eye clearance and compare tools with mcp.'
				: page === 'mcp'
					? '128 + 32 px · Look for the grip and a turning open jaw, not three lines.'
					: page === 'reference'
						? '160 + 32 px · Compare the curls and side part, not the portrait details.'
						: '128 + 32 px · Cover the names. Can you identify all three silhouettes?'}
		</footer>
	</article>
{:else}
	<div class="sheet">
		<section>
			<h2>Bots</h2>
			<div class="row">
				{#each BOTS as bot (bot.id)}
					<figure>
						{@render mark(
							'circle',
							'cobalt',
							live ? ACTIONS[at]! : 'idle',
							96,
							bot.token,
							bot.id
						)}
						<figcaption>{bot.label}</figcaption>
					</figure>
				{/each}
			</div>
		</section>

		{#if live}
			<p>{ACTIONS[at]}</p>
			<div class="row">
				{#each FACE_SHAPES as shape, i (shape.id)}
					{@render mark(
						shape.id,
						FACE_COLORS[i % FACE_COLORS.length]!.id,
						ACTIONS[at]!,
						96
					)}
				{/each}
			</div>
			<div class="row">
				{#each FACE_SHAPES as shape, i (shape.id)}
					{@render mark(
						shape.id,
						FACE_COLORS[i % FACE_COLORS.length]!.id,
						ACTIONS[at]!,
						40
					)}
				{/each}
			</div>
		{:else}
			<div class="row labels">
				{#each ACTIONS as action (action)}<p>{action}</p>{/each}
			</div>
			{#each FACE_SHAPES as shape, i (shape.id)}
				<div class="row">
					{#each ACTIONS as action (action)}
						{@render mark(
							shape.id,
							FACE_COLORS[i % FACE_COLORS.length]!.id,
							action,
							72
						)}
					{/each}
				</div>
			{/each}
			<div class="row">
				{#each ACTIONS as action (action)}{@render mark(
						'circle',
						'cobalt',
						action,
						40
					)}{/each}
			</div>
		{/if}
	</div>
{/if}

<style>
	article {
		background: var(--app-bg, #f6f0e4);
		color: var(--text, #35302b);
		padding: 32px;
		width: max-content;
		font: 12px system-ui;
	}
	header,
	footer {
		letter-spacing: 0.06em;
		opacity: 0.8;
	}
	header {
		text-transform: uppercase;
		font-weight: 600;
	}
	.cards,
	.pair {
		display: flex;
		gap: 24px;
		align-items: center;
	}
	.cards,
	.matrix {
		margin: 24px 0;
		border-block: 1px solid color-mix(in srgb, currentColor 16%, transparent);
		padding: 24px 0;
	}
	.cards > figure {
		min-width: 200px;
		gap: 16px;
	}
	h3 {
		font: italic 24px Georgia;
		margin: 0;
	}
	.matrix {
		display: grid;
		grid-template-columns: repeat(var(--columns), 76px);
		gap: 12px 4px;
		align-items: center;
		justify-items: center;
	}
	.sample {
		position: relative;
	}
	.sample :global(span) {
		display: block;
	}
	.before :global(.marks) {
		display: none;
	}
	@media (prefers-reduced-motion: no-preference) {
		.before > svg path {
			transform-box: fill-box;
			transform-origin: center;
			animation: old-link 1.11s ease-in-out infinite alternate;
		}
		.before > svg path:nth-child(2) {
			animation-delay: -0.2s;
		}
		.before > svg path:nth-child(3) {
			animation-delay: -0.4s;
		}
		@keyframes old-link {
			to {
				transform: scale(0.6);
				stroke-width: 1.82;
			}
		}
	}
	.before > svg {
		position: absolute;
		inset: 0;
		width: 100%;
	}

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
