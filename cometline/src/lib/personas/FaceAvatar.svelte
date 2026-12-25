<script lang="ts">
	import {
		FACE_EYE,
		faceColor,
		type FaceExpressionId,
		type FaceSpec,
		blinkWindow,
		shapeById
	} from './face-token';

	let {
		spec,
		seed,
		animated,
		active,
		follow = false,
		expression = 'calm'
	}: {
		spec: FaceSpec;
		seed: string;
		animated: boolean;
		active: boolean;
		follow?: boolean;
		expression?: FaceExpressionId;
	} = $props();

	const shape = $derived(shapeById(spec.shape) ?? shapeById('orb')!);
	const paint = $derived(expression);

	function motion(node: SVGGElement) {
		if (!animated) return;
		const root = node.ownerSVGElement!;
		const track = follow;
		const key = seed;
		const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
		let timer: number | undefined;

		function look(event: PointerEvent) {
			const box = root.getBoundingClientRect();
			const dx = event.clientX - (box.left + box.width / 2);
			const dy = event.clientY - (box.top + box.height / 2);
			const reach = Math.max(1, Math.hypot(dx, dy) + 1.5 * box.width);
			node.style.transform = `translate(${(1.7 * dx) / reach}px, ${(1.3 * dy) / reach}px)`;
		}
		function center() {
			node.style.removeProperty('transform');
		}
		function blink() {
			const next = blinkWindow(key);
			node.style.setProperty('--lid', next.blink ? '0.16' : '1');
			timer = window.setTimeout(blink, Math.max(16, next.waitMs));
		}
		function stop() {
			window.clearTimeout(timer);
			node.style.removeProperty('--lid');
			window.removeEventListener('pointermove', look);
			window.removeEventListener('blur', center);
			center();
		}
		function update() {
			stop();
			if (reduced.matches || document.hidden) return;
			blink();
			if (track) {
				window.addEventListener('pointermove', look);
				window.addEventListener('blur', center);
			}
		}
		update();
		reduced.addEventListener('change', update);
		document.addEventListener('visibilitychange', update);
		return () => {
			stop();
			reduced.removeEventListener('change', update);
			document.removeEventListener('visibilitychange', update);
		};
	}
</script>

<svg class={['face', paint, { animated, active }]} viewBox="0 0 32 32" aria-hidden="true">
	<g class="body">
		<path d={shape.path} fill={faceColor(spec.color).fill} />
		<g transform="translate(16 {shape.eyeY}) scale({shape.eyeScale})">
			<g class="gaze" {@attach motion}>
				<g class="eyes" fill={FACE_EYE} stroke={FACE_EYE}>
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
					{:else}
						<rect x="-5.55" y="-3.1" width="2.7" height="6.2" rx="1.35" />
						<rect x="2.85" y="-3.1" width="2.7" height="6.2" rx="1.35" />
					{/if}
				</g>
			</g>
		</g>
	</g>
</svg>

<style>
	.face {
		display: block;
		width: 100%;
		height: 100%;
	}

	.eyes {
		transform-origin: 0 0;
		transform: scaleY(var(--lid, 1));
		stroke-width: 2.2;
		stroke-linecap: round;
	}

	.eyes path {
		fill: none;
	}

	@media (prefers-reduced-motion: no-preference) {
		.animated .gaze {
			transition: transform 110ms ease-out;
		}
		.animated .eyes {
			transition: transform 55ms ease-in-out;
		}
		.animated .body {
			transform-origin: center;
			animation: welcome 580ms ease-out;
		}
		.animated.active.focus .body,
		.animated.active.curio .body {
			animation:
				welcome 580ms ease-out,
				nod 0.9s 580ms ease-in-out infinite;
		}
		.animated.active.keen .body {
			animation:
				welcome 580ms ease-out,
				lean 0.7s 580ms ease-in-out infinite;
		}
		.animated.active.happy .body {
			animation:
				welcome 580ms ease-out,
				bob 1.1s 580ms ease-in-out infinite;
		}
		.animated.active.doze .body {
			animation:
				welcome 580ms ease-out,
				droop 1.6s 580ms ease-in-out infinite;
		}
		.animated.active.wow .body {
			animation:
				welcome 580ms ease-out,
				shake 0.45s 580ms ease-in-out 2;
		}
		.animated.wink .body {
			animation:
				welcome 580ms ease-out,
				pop 0.7s ease-out;
		}
		.animated.doze:not(.active) .body {
			animation: none;
			transform: translateY(0.6px) scale(0.92);
			transform-origin: center;
			opacity: 0.72;
		}
	}

	@keyframes welcome {
		35% {
			transform: translateY(-1.7px) rotate(-7deg);
		}
		70% {
			transform: rotate(3deg);
		}
	}

	@keyframes nod {
		0%,
		100% {
			transform: translateY(0) rotate(0);
		}
		40% {
			transform: translateY(1.1px) rotate(-3deg);
		}
		70% {
			transform: translateY(-0.4px) rotate(2deg);
		}
	}

	@keyframes lean {
		50% {
			transform: translateX(1.3px) rotate(5deg);
		}
	}

	@keyframes bob {
		50% {
			transform: translateY(-1.6px) rotate(-4deg);
		}
	}

	@keyframes droop {
		50% {
			transform: translateY(1.1px) rotate(-2deg);
		}
	}

	@keyframes shake {
		20% {
			transform: translateX(-1.2px);
		}
		40% {
			transform: translateX(1.2px);
		}
		60% {
			transform: translateX(-0.7px);
		}
		80% {
			transform: translateX(0.7px);
		}
	}

	@keyframes pop {
		40% {
			transform: translateY(-1.8px) scale(1.08);
		}
		100% {
			transform: none;
		}
	}

	.eyes rect,
	.eyes circle {
		stroke: none;
	}
</style>
