export type GazePose = { x: number; y: number; ex: number; ey: number };

const REST: GazePose = { x: 0, y: 0, ex: 0, ey: 0 };

type Follower = {
	svg: SVGSVGElement;
	apply: (pose: GazePose) => void;
	seen: boolean;
};

const followers = new Set<Follower>();
let pointer: PointerEvent | null = null;
let reduced = false;
let raf = 0;
let listening = false;

function quantize(value: number): number {
	return Math.round(value * 100) / 100;
}

function poseFor(svg: SVGSVGElement, event: PointerEvent): GazePose {
	const box = svg.getBoundingClientRect();
	const dx = event.clientX - (box.left + box.width / 2);
	const dy = event.clientY - (box.top + box.height / 2);
	const reach = Math.max(1, Math.hypot(dx, dy) + 1.5 * (box.width || 32));
	const yaw = quantize((0.7 * dx) / reach);
	const pitch = quantize((-0.45 * dy) / reach);
	return {
		x: pitch,
		y: yaw,
		ex: quantize((1.8 * dx) / reach),
		ey: quantize((1.3 * dy) / reach)
	};
}

function paint() {
	raf = 0;
	for (const follower of followers) {
		if (!follower.seen || reduced || !pointer) {
			follower.apply(REST);
			continue;
		}
		follower.apply(poseFor(follower.svg, pointer));
	}
}

function schedule() {
	if (raf) return;
	raf = requestAnimationFrame(paint);
}

function onMove(event: PointerEvent) {
	pointer = event;
	schedule();
}

function rest() {
	pointer = null;
	schedule();
}

function onReduced(event: MediaQueryListEvent) {
	reduced = event.matches;
	schedule();
}

let reducedQuery: MediaQueryList | undefined;

function listen() {
	if (listening || typeof window === 'undefined') return;
	listening = true;
	reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
	reduced = reducedQuery.matches;
	window.addEventListener('pointermove', onMove);
	window.addEventListener('blur', rest);
	reducedQuery.addEventListener('change', onReduced);
}

function unlisten() {
	if (!listening || followers.size > 0) return;
	listening = false;
	window.removeEventListener('pointermove', onMove);
	window.removeEventListener('blur', rest);
	reducedQuery?.removeEventListener('change', onReduced);
	cancelAnimationFrame(raf);
	raf = 0;
	pointer = null;
}

export function trackFaceGaze(svg: SVGSVGElement, apply: (pose: GazePose) => void): () => void {
	const follower: Follower = { svg, apply, seen: true };
	followers.add(follower);
	listen();
	const observer =
		typeof IntersectionObserver === 'undefined'
			? undefined
			: new IntersectionObserver(([entry]) => {
					if (!entry || entry.isIntersecting === follower.seen) return;
					follower.seen = entry.isIntersecting;
					schedule();
				});
	observer?.observe(svg);
	schedule();
	return () => {
		followers.delete(follower);
		observer?.disconnect();
		apply(REST);
		unlisten();
	};
}
