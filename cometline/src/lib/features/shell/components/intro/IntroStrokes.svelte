<script lang="ts">
	import { FACE_INK } from '#lib/personas/face-token.js';
	import {
		introFlights,
		introLine,
		introTail,
		type IntroStage
	} from '#lib/features/shell/intro-timeline.js';

	let {
		now,
		stage,
		front = false,
		opacity = 1
	}: { now: number; stage: IntroStage; front?: boolean; opacity?: number } = $props();

	const blurId = $props.id();
	const tail = $derived(front ? null : introTail(now, stage));
	const line = $derived(front ? null : introLine(now));
	const flights = $derived(introFlights(now).filter((flight) => flight.message === front));
</script>

<svg class="strokes" style:opacity aria-hidden="true">
	<defs>
		<filter id={blurId} x="-50%" y="-50%" width="200%" height="200%">
			<feGaussianBlur stdDeviation="10" />
		</filter>
	</defs>
	<g transform="translate({stage.width / 2} {stage.height / 2}) scale({stage.scale})">
		{#if line}
			<path class="accent" d={line.body} opacity="0.85" />
			<path d={line.ink} fill="none" stroke={FACE_INK} stroke-width="1.2" opacity="0.5" />
		{/if}
		{#if tail}
			<path class="halo" d={tail.halo} opacity={tail.haloOpacity} filter="url(#{blurId})" />
			<path class="accent" d={tail.body} />
			{#each tail.strands as strand, i (i)}
				<path
					class={strand.light ? 'halo' : 'accent'}
					d={strand.d}
					opacity={strand.light ? 0.6 : 0.75}
				/>
			{/each}
		{/if}
		{#each flights as flight, i (i)}
			<path class="accent" d={flight.trail} opacity="0.55" />
			<g transform="translate({flight.x} {flight.y}) scale({flight.scale})">
				{#if flight.message}
					<path
						class="speech"
						d="M-5 -11H5A10.5 10.5 0 0 1 5 10H2L-9 17L-6 10A10.5 10.5 0 0 1 -5 -11Z"
						stroke={FACE_INK}
						stroke-width="2"
						stroke-linejoin="round"
					/>
					{#each [-6, 0, 6] as x (x)}
						<circle class="accent" cx={x} cy="-0.5" r="2" />
					{/each}
				{:else}
					<circle class="accent" r="10" />
					<circle
						cx="1.5"
						cy="-1.5"
						r="10"
						fill="none"
						stroke={FACE_INK}
						stroke-width="1.6"
						stroke-dasharray="40 30"
					/>
				{/if}
			</g>
		{/each}
	</g>
</svg>

<style>
	.strokes {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		overflow: hidden;
		pointer-events: none;
	}

	.accent {
		fill: var(--intro-accent);
	}

	.halo {
		fill: var(--face-highlight);
	}

	.speech {
		fill: var(--panel-bg);
	}
</style>
