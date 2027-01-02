<script lang="ts">
	import { onMount } from 'svelte';
	import PersonaMark from '#lib/personas/PersonaMark.svelte';
	import {
		createIntroController,
		INTRO_BACKDROP_SRC
	} from '#lib/features/shell/intro-controller.svelte.js';
	import {
		INTRO_TITLE_TOP,
		introBackdrop,
		introExpression,
		introPose,
		introRoleSize
	} from '#lib/features/shell/intro-timeline.js';
	import IntroStrokes from './intro/IntroStrokes.svelte';
	import IntroTitleCard from './intro/IntroTitleCard.svelte';

	const intro = createIntroController();
	onMount(intro.start);

	const backdrop = $derived(introBackdrop(intro.now, intro.exit));
	const actors = $derived(
		intro.cast.map((actor) => ({
			actor,
			box: introRoleSize(actor.role),
			pose: introPose(actor.role, intro.now, intro.stage, intro.exit),
			expression: introExpression(actor.role, intro.now)
		}))
	);
</script>

<svelte:window onkeydowncapture={intro.onKey} />

<div class="intro" style:--intro-accent={intro.accent}>
	<div class="backdrop" style:opacity={backdrop.scene} aria-hidden="true">
		<img
			src={INTRO_BACKDROP_SRC}
			alt=""
			style:opacity={backdrop.image}
			style:scale={backdrop.zoom}
		/>
		<div class="veil" style:opacity={backdrop.veil}></div>
	</div>

	<IntroStrokes now={intro.now} stage={intro.stage} opacity={backdrop.title} />

	<div
		class="title"
		style:opacity={backdrop.title}
		style:transform="translate(-50%, 0) scale({intro.stage.scale}) translateY({INTRO_TITLE_TOP}px)"
	>
		<IntroTitleCard now={intro.now} />
	</div>

	{#each actors as { actor, box, pose, expression } (actor.id)}
		<div
			class="actor"
			data-role={actor.role}
			aria-hidden="true"
			style:width="{box}px"
			style:height="{box}px"
			style:opacity={pose.opacity}
			style:transform="translate({pose.x - box / 2}px, {pose.y - box / 2}px) scale({pose.size /
				box})"
			style:--face-look-x="{pose.look}px"
			style:--face-eyes-open={pose.eyes}
		>
			<div class="glow" style:opacity={pose.glow}></div>
			<div
				class={['mark', { image: actor.persona.hasImageAvatar }]}
				style:transform="rotate({pose.rotate}deg) scale({pose.scaleX}, {pose.scaleY})"
			>
				<PersonaMark
					avatarSrc={actor.persona.avatarSrc}
					avatarToken={actor.persona.avatarToken}
					seed={actor.id}
					animated={!intro.still}
					active={!intro.still && !intro.exit}
					{expression}
				/>
			</div>
		</div>
	{/each}

	<IntroStrokes now={intro.now} stage={intro.stage} front opacity={backdrop.title} />

	<button type="button" class="skip" aria-label="Skip intro" onclick={intro.finish}>
		<span style:opacity={backdrop.hint * backdrop.title}>Press Esc to skip</span>
	</button>
</div>

<style>
	.intro {
		position: fixed;
		inset: 0;
		z-index: 90;
		overflow: hidden;
	}

	.backdrop,
	.backdrop img,
	.veil,
	.skip {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
	}

	.backdrop {
		background: linear-gradient(var(--intro-bg), var(--intro-bg-deep));
	}

	.backdrop img {
		object-fit: cover;
	}

	.veil {
		background:
			radial-gradient(
				circle calc(max(100vw, 100vh) * 0.62) at center,
				color-mix(in srgb, var(--intro-veil) 55%, transparent) 16%,
				color-mix(in srgb, var(--intro-veil) 22%, transparent) 60%,
				transparent
			),
			radial-gradient(
				circle calc(max(100vw, 100vh) * 0.78) at center,
				transparent 20%,
				var(--intro-vignette)
			);
	}

	.title {
		position: absolute;
		left: 50%;
		top: 50%;
		width: 680px;
		transform-origin: 50% 0;
		pointer-events: none;
	}

	.actor {
		position: absolute;
		left: 0;
		top: 0;
		pointer-events: none;
	}

	.glow {
		position: absolute;
		inset: -35%;
		border-radius: var(--radius-circle);
		background: radial-gradient(
			closest-side,
			color-mix(in srgb, var(--intro-glow) 85%, transparent),
			color-mix(in srgb, var(--intro-glow) 70%, transparent) 55%,
			transparent
		);
	}

	.mark {
		position: relative;
		width: 100%;
		height: 100%;
	}

	.mark.image {
		overflow: hidden;
		border-radius: var(--radius-circle);
		background: var(--panel-bg);
		box-shadow: var(--shadow-card);
	}

	.skip {
		display: flex;
		align-items: flex-end;
		justify-content: center;
		cursor: pointer;
	}

	.skip:focus-visible {
		outline-offset: -4px;
	}

	.skip span {
		margin-bottom: 24px;
		font-size: 13px;
		color: var(--intro-ink-soft);
	}
</style>
