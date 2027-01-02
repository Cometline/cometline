<script lang="ts">
	import { untrack } from 'svelte';
	import { DEFAULT_FACE_EXPRESSION } from './face-action';
	import {
		createFaceMotion,
		faceFrame,
		faceTarget,
		parkedFace,
		type FaceFrame
	} from './face-motion';
	import { trackFaceGaze, type GazePose } from './face-gaze';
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
	// Props read through a changing parent object notify even when equal.
	// Restarting the motion each time would stack nudges on the parked spring.
	const motionSeed = $derived(seed);
	const motionOn = $derived(animated);
	const gazeOn = $derived(animated && follow);

	let live = $state.raw<FaceFrame>();
	let gazePose = $state<GazePose>({ x: 0, y: 0, ex: 0, ey: 0 });
	const frame = $derived.by(() => {
		if (live) return live;
		const parked = parkedFace(seed);
		return faceFrame(parked?.value ?? target, parked?.clock ?? { phase: 0, turn: 0 }, seed);
	});

	let retarget: ((next: Float64Array) => void) | undefined;
	$effect(() => {
		const next = target;
		retarget?.(next);
	});

	function motion(root: SVGSVGElement) {
		if (!motionOn) return;
		const key = motionSeed;
		const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
		const springs = createFaceMotion(
			untrack(() => target),
			key
		);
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
		// content-visibility can pause this loop without unmounting the face.
		// Wake it again when the thread comes back, instead of waiting for a blink.
		function onVisible() {
			if (document.hidden || raf) return;
			wake();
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
			// A space switch hides this thread with content-visibility. Stopping
			// there freezes the spring until the next blink. Keep it moving.
			if (document.hidden) return;
			running = true;
			if (seen) blink();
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
		document.addEventListener('visibilitychange', onVisible);
		root.addEventListener('contentvisibilityautostatechange', onVisible);
		return () => {
			springs.park();
			stop();
			observer?.disconnect();
			reduced.removeEventListener('change', update);
			document.removeEventListener('visibilitychange', onVisible);
			root.removeEventListener('contentvisibilityautostatechange', onVisible);
			retarget = undefined;
			live = undefined;
		};
	}

	function gaze(svg: SVGSVGElement) {
		if (!gazeOn) return;
		return trackFaceGaze(svg, (next) => {
			gazePose = next;
		});
	}
</script>

<svg
	class={['face', expression, { animated, active }]}
	viewBox="0 0 32 32"
	aria-hidden="true"
	{@attach motion}
	{@attach gaze}
>
	<g class="turn" style:transform="rotateX({gazePose.x}rad) rotateY({gazePose.y}rad)">
		<g class="body">
			<g transform={frame.transform}>
				<path d={frame.body} fill={color.fill} />
				<clipPath id="{clipId}-clip"><path d={frame.body} /></clipPath>
				<g clip-path="url(#{clipId}-clip)">
					{#if 'shade' in shape}
						<path d={shape.shade} fill={FACE_INK} opacity="0.31" />
						<path d={shape.shine} fill="var(--face-highlight)" opacity="0.29" />
					{/if}
					<path d={texture.dark} fill={FACE_INK} opacity="0.34" />
					<path d={texture.light} fill="var(--face-highlight)" opacity="0.5" />
				</g>
				<path d={frame.ink} fill={FACE_INK} fill-rule="evenodd" />
				<g transform="translate(16 {shape.eyeY}) scale({shape.eyeScale})">
					<g class="gaze" style:transform="translate({gazePose.ex}px, {gazePose.ey}px)">
						<g class={['eyes', expression]} stroke={color.eye}>
							{#each frame.eyes as eye, i (i)}
								<path class="eye" d={eye.d} stroke-width={eye.width} />
							{/each}
						</g>
					</g>
				</g>
			</g>
		</g>
		<g class="marks" stroke={FACE_INK}>
			{#if expression === 'link'}
				<g class="wrench" stroke="none">
					<path
						fill="color-mix(in srgb, {color.fill} 54%, var(--panel-bg))"
						d="M25.4 14.4 A4.1 4.1 0 0 1 27 7 L26.5 10.5 L29 11.5 L31 9 A4.1 4.1 0 0 1 28.5 15.4 L25.4 25 A1.9 1.9 0 0 1 21.8 23.8 Z"
					/>
					<path
						fill={color.fill}
						d="M21.2 20.7 C22.2 18.5 27.8 20.6 26.7 23 C25.9 25.3 20 23.4 21.2 20.7 Z"
					/>
				</g>
			{:else}
				<g transform="rotate({frame.turn} 16 16)">
					{#each frame.marks as mark, i (i)}
						<path
							d={mark.d}
							stroke-width={mark.width}
							fill={mark.filled ? FACE_INK : 'none'}
						/>
					{/each}
				</g>
			{/if}
		</g>
	</g>
</svg>

<style>
	.face {
		display: block;
		width: 100%;
		height: 100%;
		overflow: visible;
		transform-box: fill-box;
		perspective: 140%;
	}

	.turn {
		transform-box: view-box;
		transform-origin: 16px 16px;
		transform-style: preserve-3d;
	}

	/* Scripted scenes, such as the intro, steer the eyes from outside. */
	.gaze {
		translate: var(--face-look-x, 0px) 0;
	}

	.eyes {
		fill: none;
		transform: scaleY(var(--face-eyes-open, 1));
		opacity: clamp(0, calc(var(--face-eyes-open, 1) * 20), 1);
	}

	.eyes,
	.marks {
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
		.animated .turn,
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
