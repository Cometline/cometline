<script lang="ts">
	import { untrack } from 'svelte';
	import { DEFAULT_FACE_EXPRESSION } from './face-action';
	import { createFaceMotion, faceFrame, faceTarget, type FaceFrame } from './face-motion';
	import { faceTexture } from './face-texture';
	import {
		FACE_INK,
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
		expression = DEFAULT_FACE_EXPRESSION
	}: {
		spec: FaceSpec;
		seed: string;
		animated: boolean;
		active: boolean;
		follow?: boolean;
		expression?: FaceExpressionId;
	} = $props();

	const clipId = $props.id();
	const shape = $derived(shapeById(spec.shape) ?? shapeById('circle')!);
	const color = $derived(faceColor(spec.color));
	const texture = $derived(faceTexture(color.id));
	const target = $derived(faceTarget(shape.id, expression, active));

	let live = $state.raw<FaceFrame>();
	const frame = $derived(live ?? faceFrame(target, { phase: 0, turn: 0 }, seed));

	let retarget: ((next: Float64Array) => void) | undefined;
	$effect(() => {
		const next = target;
		retarget?.(next);
	});

	function motion(root: SVGSVGElement) {
		if (!animated) return;
		const key = seed;
		const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
		const springs = createFaceMotion(untrack(() => target));
		let raf = 0;
		let last = 0;
		let blinkTimer: number | undefined;
		let seen = true;
		let running = false;

		function tick(now: number) {
			const moving = springs.step(last ? (now - last) / 1000 : 1 / 60);
			last = now;
			live = faceFrame(springs.value, springs.clock, key);
			raf = moving ? requestAnimationFrame(tick) : 0;
		}
		function wake() {
			if (!running || raf) return;
			last = 0;
			raf = requestAnimationFrame(tick);
		}
		function blink() {
			const next = blinkWindow(key);
			root.style.setProperty('--blink', next.blink ? '0.12' : '1');
			if (next.blink) {
				springs.nudge(0.45);
				wake();
			}
			blinkTimer = window.setTimeout(blink, Math.max(16, next.waitMs));
		}
		function stop() {
			running = false;
			cancelAnimationFrame(raf);
			raf = 0;
			window.clearTimeout(blinkTimer);
			root.style.removeProperty('--blink');
		}
		function update() {
			stop();
			if (reduced.matches) {
				live = undefined;
				return;
			}
			if (document.hidden || !seen) return;
			running = true;
			blink();
			wake();
		}

		retarget = (next) => {
			springs.retarget(next);
			wake();
		};
		springs.nudge(1.6);
		update();
		// Long threads keep one face per turn. Only the ones on screen may run.
		const observer =
			typeof IntersectionObserver === 'undefined'
				? undefined
				: new IntersectionObserver(([entry]) => {
						if (!entry || entry.isIntersecting === seen) return;
						seen = entry.isIntersecting;
						update();
					});
		observer?.observe(root);
		reduced.addEventListener('change', update);
		document.addEventListener('visibilitychange', update);
		return () => {
			stop();
			observer?.disconnect();
			reduced.removeEventListener('change', update);
			document.removeEventListener('visibilitychange', update);
			retarget = undefined;
			live = undefined;
		};
	}

	function gaze(node: SVGGElement) {
		if (!animated || !follow) return;
		const root = node.ownerSVGElement!;
		const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
		function look(event: PointerEvent) {
			if (reduced.matches) return;
			const box = root.getBoundingClientRect();
			const dx = event.clientX - (box.left + box.width / 2);
			const dy = event.clientY - (box.top + box.height / 2);
			const reach = Math.max(1, Math.hypot(dx, dy) + 1.5 * box.width);
			node.style.transform = `translate(${(1.7 * dx) / reach}px, ${(1.3 * dy) / reach}px)`;
		}
		function center() {
			node.style.removeProperty('transform');
		}
		window.addEventListener('pointermove', look);
		window.addEventListener('blur', center);
		reduced.addEventListener('change', center);
		return () => {
			window.removeEventListener('pointermove', look);
			window.removeEventListener('blur', center);
			reduced.removeEventListener('change', center);
			center();
		};
	}
</script>

<svg
	class={['face', expression, { animated, active }]}
	viewBox="0 0 32 32"
	aria-hidden="true"
	{@attach motion}
>
	<g class="body" transform={frame.transform}>
		<path d={frame.body} fill={color.fill} />
		<clipPath id="{clipId}-clip"><path d={frame.body} /></clipPath>
		<g clip-path="url(#{clipId}-clip)">
			<g transform="rotate({frame.turn} 16 16)">
				<path d={texture.dark} fill={FACE_INK} opacity="0.34" />
				<path d={texture.light} fill="#fff8ea" opacity="0.5" />
			</g>
		</g>
		<path d={frame.ink} fill={FACE_INK} fill-rule="evenodd" />
		<g transform="translate(16 {shape.eyeY}) scale({shape.eyeScale})">
			<g class="gaze" {@attach gaze}>
				<g class={['eyes', expression]} stroke={color.eye}>
					{#each frame.eyes as eye, i (i)}
						<path class="eye" d={eye.d} stroke-width={eye.width} />
					{/each}
				</g>
			</g>
		</g>
	</g>
	<g class="marks" stroke={FACE_INK} transform="rotate({frame.turn} 16 16)">
		{#each frame.marks as mark, i (i)}
			<path d={mark.d} stroke-width={mark.width} />
		{/each}
	</g>
</svg>

<style>
	.face {
		display: block;
		width: 100%;
		height: 100%;
		overflow: visible;
	}

	.eyes,
	.marks {
		fill: none;
		stroke-linecap: round;
	}

	.eye {
		transform-box: fill-box;
		transform-origin: center;
		transform: scaleY(var(--blink, 1));
	}

	.doze:not(.active) .body {
		opacity: 0.78;
	}

	@media (prefers-reduced-motion: no-preference) {
		.animated .gaze {
			transition: transform 110ms ease-out;
		}

		.animated .eye {
			transition: transform 90ms ease-in-out;
		}

		.animated .body {
			transition: opacity 280ms ease;
		}
	}
</style>
