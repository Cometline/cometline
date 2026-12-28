<script lang="ts">
	import { untrack } from 'svelte';
	import { DEFAULT_FACE_EXPRESSION } from './face-action';
	import FaceLook from './FaceLook.svelte';
	import { faceLook, lookEye, lookMouth } from './face-look';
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
	const look = $derived(faceLook(color.id));
	const texture = $derived(faceTexture(color.id));
	const target = $derived(faceTarget(shape.id, expression, active));

	let live = $state.raw<FaceFrame>();
	let gazePose = $state<GazePose>({ x: 0, y: 0, ex: 0, ey: 0 });
	const frame = $derived.by(() => {
		if (live) return live;
		const parked = parkedFace(seed);
		return faceFrame(parked?.value ?? target, parked?.clock ?? { phase: 0, turn: 0 }, seed);
	});
	const eyes = $derived(look ? frame.eyes.map(lookEye) : []);
	const mouth = $derived(look ? lookMouth(expression) : undefined);

	let retarget: ((next: Float64Array) => void) | undefined;
	$effect(() => {
		const next = target;
		retarget?.(next);
	});

	function motion(root: SVGSVGElement) {
		if (!animated) return;
		const key = seed;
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
		if (!animated || !follow) return;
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
		{#if look}
			<circle class="sky" cx="16" cy="16" r="15.4" fill={look.sky} />
		{/if}
		<g class="body">
			<g transform={frame.transform}>
				{#if look}
					<FaceLook {look} layer="back" />
				{/if}
				<g
					transform={look
						? 'translate(16 13.8) scale(0.82) translate(-16 -16)'
						: undefined}
				>
					<path d={frame.body} fill={look ? look.skin : color.fill} />
					{#if !look}
						<clipPath id="{clipId}-clip"><path d={frame.body} /></clipPath>
						<g clip-path="url(#{clipId}-clip)">
							<g transform="rotate({frame.turn} 16 16)">
								<path d={texture.dark} fill={FACE_INK} opacity="0.34" />
								<path d={texture.light} fill="#fff8ea" opacity="0.5" />
							</g>
						</g>
						<path d={frame.ink} fill={FACE_INK} fill-rule="evenodd" />
					{/if}
					{#if look}
						<ellipse
							cx="9.7"
							cy="18.9"
							rx="2.7"
							ry="1.55"
							fill={look.blush}
							opacity="0.78"
						/>
						<ellipse
							cx="22.3"
							cy="18.9"
							rx="2.7"
							ry="1.55"
							fill={look.blush}
							opacity="0.78"
						/>
					{/if}
					<g transform="translate(16 {shape.eyeY}) scale({shape.eyeScale})">
						<g
							class="gaze"
							style:transform="translate({gazePose.ex}px, {gazePose.ey}px)"
						>
							{#if look}
								<g class={['eyes', 'look-eyes', expression]}>
									{#each eyes as eye, i (i)}
										{#if eye.kind === 'open'}
											<g class="eye">
												<ellipse
													cx={eye.cx}
													cy={eye.cy}
													rx={eye.rx}
													ry={eye.ry}
													fill={look.sclera}
													stroke={look.outline}
													stroke-width="0.28"
												/>
												<ellipse
													cx={eye.cx}
													cy={eye.cy + eye.ry * 0.08}
													rx={eye.rx * 0.7}
													ry={eye.ry * 0.72}
													fill={look.iris}
												/>
												<ellipse
													cx={eye.cx}
													cy={eye.cy + eye.ry * 0.12}
													rx={eye.rx * 0.34}
													ry={eye.ry * 0.38}
													fill={look.pupil}
												/>
												<circle
													cx={eye.cx - eye.rx * 0.3}
													cy={eye.cy - eye.ry * 0.34}
													r={Math.max(0.42, eye.rx * 0.3)}
													fill={look.sclera}
												/>
											</g>
										{:else}
											<path
												class="eye"
												d={eye.d}
												stroke={look.lid}
												stroke-width={eye.width}
												fill="none"
											/>
										{/if}
									{/each}
								</g>
							{:else}
								<g class={['eyes', expression]} stroke={color.eye}>
									{#each frame.eyes as eye, i (i)}
										<path class="eye" d={eye.d} stroke-width={eye.width} />
									{/each}
								</g>
							{/if}
						</g>
					</g>
					{#if look && mouth}
						{#if mouth.kind === 'o'}
							<ellipse
								cx={16 + mouth.cx}
								cy={shape.eyeY + mouth.cy}
								rx={mouth.r}
								ry={mouth.r * 1.08}
								fill={look.mouth}
							/>
						{:else}
							<path
								d={mouth.d}
								transform="translate(16 {shape.eyeY})"
								fill="none"
								stroke={look.mouth}
								stroke-width={mouth.kind === 'line' ? 0.7 : 0.85}
								stroke-linecap="round"
							/>
						{/if}
					{/if}
				</g>
				{#if look}
					<FaceLook {look} layer="front" />
				{/if}
			</g>
		</g>
		<g class="marks" stroke={FACE_INK}>
			<g transform="rotate({frame.turn} 16 16)">
				{#each frame.marks as mark, i (i)}
					<path
						d={mark.d}
						stroke-width={mark.width}
						fill={mark.filled ? FACE_INK : 'none'}
					/>
				{/each}
			</g>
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

	.eyes {
		fill: none;
	}

	.look-eyes {
		fill: unset;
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
