<script lang="ts">
	import { onMount } from 'svelte';

	import {
		FACE_BODY,
		type FaceExpressionPaint,
		type FaceSpec,
		blinkWindow,
		shapeById
	} from './face-token';

	let {
		spec,
		seed,
		follow = false
	}: {
		spec: FaceSpec;
		seed: string;
		follow?: boolean;
	} = $props();

	let blink = $state(false);
	let gaze = $state({ x: 0, y: 0 });
	let root = $state<SVGSVGElement | null>(null);
	let reduced = false;

	const shape = $derived(shapeById(spec.shape) ?? shapeById('orb')!);
	const paint = $derived<FaceExpressionPaint>(blink ? 'blink' : spec.expression);

	function gazeTarget(event: PointerEvent) {
		if (!root) return { x: 0, y: 0 };
		const box = root.getBoundingClientRect();
		const dx = event.clientX - (box.left + box.width / 2);
		const dy = event.clientY - (box.top + box.height / 2);
		const distance = Math.hypot(dx, dy);
		if (distance < 0.5) return { x: 0, y: 0 };
		const reach = distance / (distance + 1.5 * box.width);
		return { x: (dx / distance) * 1.7 * reach, y: (dy / distance) * 1.3 * reach };
	}

	onMount(() => {
		reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		if (reduced) return;
		let timer = 0;
		const arm = () => {
			const next = blinkWindow(seed);
			blink = next.blink;
			timer = window.setTimeout(arm, Math.max(16, next.waitMs));
		};
		arm();
		return () => window.clearTimeout(timer);
	});

	function onPointerMove(event: PointerEvent) {
		if (!follow || reduced) return;
		gaze = gazeTarget(event);
	}

	function onPointerLeave() {
		gaze = { x: 0, y: 0 };
	}
</script>

<svg
	bind:this={root}
	class="face"
	viewBox="0 0 32 32"
	aria-hidden="true"
	onpointermove={onPointerMove}
	onpointerleave={onPointerLeave}
>
	<path d={shape.path} fill={FACE_BODY} />
	<g
		class="eyes"
		style:transform="translate({gaze.x}px, {gaze.y}px)"
		transform="translate(16 {shape.eyeY}) scale({shape.eyeScale})"
	>
		{#if paint === 'happy'}
			<path d="M-6.4 1.1 C-5.4 -1.9 -3.0 -1.9 -2.0 1.1" />
			<path d="M2.0 1.1 C3.0 -1.9 5.4 -1.9 6.4 1.1" />
		{:else if paint === 'wink'}
			<rect x="-5.55" y="-3.1" width="2.7" height="6.2" rx="1.35" />
			<path d="M2.0 1.0 C3.0 -1.9 5.4 -1.9 6.4 1.0" />
		{:else if paint === 'keen'}
			<rect x="-4.15" y="-4.1" width="2.7" height="6.6" rx="1.35" />
			<rect x="3.95" y="-4.1" width="2.7" height="6.6" rx="1.35" />
		{:else if paint === 'focus'}
			<rect x="-6.4" y="-1.15" width="4.4" height="2.3" rx="1.15" />
			<rect x="2.0" y="-1.15" width="4.4" height="2.3" rx="1.15" />
		{:else if paint === 'wow'}
			<circle cx="-4.45" cy="0" r="2.55" />
			<circle cx="4.45" cy="0" r="2.55" />
		{:else if paint === 'doze'}
			<path d="M-6.4 -0.4 C-5.3 2.0 -3.1 2.0 -2.0 -0.4" />
			<path d="M2.0 -0.4 C3.1 2.0 5.3 2.0 6.4 -0.4" />
		{:else if paint === 'curio'}
			<rect x="-5.6" y="-3.8" width="2.7" height="7.2" rx="1.35" />
			<circle cx="4.35" cy="0.4" r="1.95" />
		{:else if paint === 'blink'}
			<rect x="-6.0" y="-0.65" width="3.8" height="1.3" rx="0.65" />
			<rect x="2.2" y="-0.65" width="3.8" height="1.3" rx="0.65" />
		{:else}
			<rect x="-5.55" y="-3.1" width="2.7" height="6.2" rx="1.35" />
			<rect x="2.85" y="-3.1" width="2.7" height="6.2" rx="1.35" />
		{/if}
	</g>
</svg>

<style>
	.face {
		display: block;
		width: 100%;
		height: 100%;
	}

	.eyes {
		fill: #faf9f6;
		stroke: #faf9f6;
		stroke-width: 2.2;
		stroke-linecap: round;
	}

	.eyes rect,
	.eyes circle {
		stroke: none;
	}
</style>
