import { onDestroy } from 'svelte';
import { activeSpaceId, switchSpace } from '#lib/actions/switch-space.js';

const RELEASE_MS = 90;
const SETTLE_MS = 240;
const COMMIT_DISTANCE = 0.5;

type Page = { id: string; position: number };

export function createSpaceSwipe(getIds: () => string[]) {
	let frame = $state.raw<Page[] | null>(null);
	let progress = $state(0);
	let settling = $state(false);
	let drag = 0;
	let releaseTimer: ReturnType<typeof setTimeout>;
	let settleTimer: ReturnType<typeof setTimeout>;
	let destroyed = false;

	const center = $derived(frame?.find((page) => page.position === 0)?.id ?? activeSpaceId());
	const pages = $derived(frame ?? [{ id: center, position: 0 }]);

	function reset() {
		frame = null;
		progress = 0;
		drag = 0;
	}

	function finishSlide() {
		clearTimeout(settleTimer);
		settling = false;
		reset();
	}

	function slideTo(position: number) {
		clearTimeout(settleTimer);
		settling = true;
		progress = position;
		if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
			finishSlide();
			return;
		}
		settleTimer = setTimeout(finishSlide, SETTLE_MS + 50);
	}

	async function release() {
		const target = pages.find((page) => page.position === Math.sign(progress));
		if (target && Math.abs(progress) >= COMMIT_DISTANCE) {
			slideTo(target.position);
			await switchSpace(target.id);
			if (!destroyed) finishSlide();
			return;
		}
		slideTo(0);
	}

	function wheel(event: WheelEvent) {
		if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
		event.preventDefault();
		clearTimeout(settleTimer);
		settling = false;
		if (!frame) {
			const ids = getIds();
			const index = ids.indexOf(activeSpaceId());
			if (index < 0) return;
			frame = ids
				.map((id, i) => ({ id, position: i - index }))
				.filter((page) => Math.abs(page.position) <= 1);
		}
		const width = (event.currentTarget as HTMLElement).clientWidth || 250;
		drag += event.deltaX / width;
		const index = getIds().indexOf(center);
		const last = getIds().length - 1;
		const edge = (drag > 0 && index === last) || (drag < 0 && index === 0);
		const overflow = Math.max(0, Math.abs(drag) - COMMIT_DISTANCE);
		const resisted =
			Math.sign(drag) * (Math.min(Math.abs(drag), COMMIT_DISTANCE) + overflow * 0.28);
		progress = Math.max(-1, Math.min(1, edge ? drag * 0.28 : resisted));
		clearTimeout(releaseTimer);
		releaseTimer = setTimeout(() => {
			if (!destroyed) void release();
		}, RELEASE_MS);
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
			return !!frame;
		},
		duration: SETTLE_MS,
		choose(id: string) {
			void switchSpace(id);
		},
		wheel,
		finishSlide
	};
}
