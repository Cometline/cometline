import { onDestroy } from 'svelte';
import { activeSpaceId, previewSpace, switchSpace } from '#lib/actions/switch-space.js';

const RELEASE_MS = 90;
const SETTLE_MS = 240;
const COMMIT_DISTANCE = 0.38;
const BOUNCE_MS = 400;
const NEW_SWIPE_MIN = 12;
const NEW_SWIPE_RISE = 8;

type Page = { id: string; position: number };

function wheelMomentum(event: WheelEvent): boolean | undefined {
	if (!('momentum' in event)) return undefined;
	return Boolean((event as WheelEvent & { momentum?: boolean }).momentum);
}

export function createSpaceSwipe(getIds: () => string[]) {
	// Freeze page positions until both navigation and the slide finish. The
	// foreground can change while switchSpace is still waiting for the route.
	let frame = $state.raw<Page[] | null>(null);
	let progress = $state(0);
	let settling = $state(false);
	let switching = $state(false);
	let previewId = '';
	let lastAbsDelta = 0;
	let spent = false;
	let spentDir = 0;
	let spentAt = 0;
	let releaseTimer: ReturnType<typeof setTimeout>;
	let settleTimer: ReturnType<typeof setTimeout>;
	let destroyed = false;

	const center = $derived(frame?.find((page) => page.position === 0)?.id ?? activeSpaceId());
	const pages = $derived(frame ?? [{ id: center, position: 0 }]);

	function reset() {
		frame = null;
		progress = 0;
		previewId = '';
	}

	function reducedMotion() {
		return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	}

	function finishSlide() {
		clearTimeout(settleTimer);
		settling = false;
		if (!switching) reset();
	}

	function slideTo(position: number) {
		clearTimeout(settleTimer);
		settling = true;
		progress = position;
		if (reducedMotion()) {
			finishSlide();
			return;
		}
		// No transitionend if already at the destination or the sidebar is hidden.
		settleTimer = setTimeout(finishSlide, SETTLE_MS + 50);
	}

	async function choose(id: string) {
		if (switching || id === center) return;
		switching = true;
		try {
			const success = await switchSpace(id);
			if (!destroyed && !success && frame) slideTo(0);
		} finally {
			switching = false;
			if (!settling) reset();
		}
	}

	function leftover(event: WheelEvent, abs: number) {
		const dir = Math.sign(event.deltaX);
		const reverse = dir !== 0 && spentDir !== 0 && dir !== spentDir;
		if (reverse && Date.now() - spentAt < BOUNCE_MS) return true;
		const momentum = wheelMomentum(event);
		if (momentum !== undefined) return momentum;
		if (reverse) return false;
		return !(abs >= NEW_SWIPE_MIN && abs >= lastAbsDelta + NEW_SWIPE_RISE);
	}

	function release() {
		spent = true;
		spentDir = Math.sign(progress);
		spentAt = Date.now();
		const target = pages.find((page) => page.position === Math.sign(progress));
		if (target && Math.abs(progress) >= COMMIT_DISTANCE && center === activeSpaceId()) {
			slideTo(target.position);
			void choose(target.id);
		} else {
			slideTo(0);
		}
	}

	function wheel(event: WheelEvent) {
		if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
		event.preventDefault();
		const abs = Math.abs(event.deltaX);
		if (spent) {
			// Trackpad inertia keeps sending wheels after the fingers lift, and a
			// still cursor keeps those events on the sidebar. Treat decaying
			// same-direction deltas and reverse bounce as leftovers. A rising
			// same-direction burst is a new swipe, even if the mouse has not moved.
			if (leftover(event, abs)) {
				lastAbsDelta = abs;
				return;
			}
			spent = false;
			switching = false;
			settling = false;
			clearTimeout(settleTimer);
			frame = null;
			progress = 0;
		}
		if (!frame) {
			const ids = getIds();
			const index = ids.indexOf(activeSpaceId());
			if (index < 0) return;
			frame = ids
				.map((id, i) => ({ id, position: i - index }))
				.filter((page) => Math.abs(page.position) <= 1);
		}
		const width = (event.currentTarget as HTMLElement).clientWidth || 250;
		let next = progress + event.deltaX / width;
		const ids = getIds();
		const index = ids.indexOf(center);
		if ((next > 0 && index === ids.length - 1) || (next < 0 && index === 0)) next *= 0.28;
		progress = Math.max(-1, Math.min(1, next));
		const target = pages.find((page) => page.position === Math.sign(progress));
		if (target && target.id !== center && target.id !== previewId) {
			previewId = target.id;
			void previewSpace(target.id);
		}
		// Trackpad inertia keeps sending decaying deltas after the fingers lift.
		// Commit then, instead of waiting for the stream to go fully quiet.
		const inertia = lastAbsDelta > 0 && abs < lastAbsDelta && abs <= 12;
		lastAbsDelta = abs;
		clearTimeout(releaseTimer);
		if (inertia && Math.abs(progress) >= COMMIT_DISTANCE) {
			release();
			return;
		}
		releaseTimer = setTimeout(release, RELEASE_MS);
	}

	onDestroy(() => {
		destroyed = true;
		clearTimeout(releaseTimer);
		clearTimeout(settleTimer);
	});

	return {
		get center() {
			return center;
		},
		get pages() {
			return pages;
		},
		get progress() {
			return progress;
		},
		get settling() {
			return settling;
		},
		get busy() {
			return switching || !!frame;
		},
		duration: SETTLE_MS,
		choose,
		wheel,
		finishSlide
	};
}
