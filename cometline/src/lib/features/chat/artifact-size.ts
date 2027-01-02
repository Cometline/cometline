/** Bounds for the inline artifact preview, in CSS px. */
export const ARTIFACT_MIN_HEIGHT = 80;
export const ARTIFACT_MAX_HEIGHT = 640;
/** Placeholder until the frame reports its content height. */
export const ARTIFACT_DEFAULT_HEIGHT = 240;
/** Height given to layouts that fill their viewport, such as `100vh` pages. */
export const ARTIFACT_STAGE_HEIGHT = 400;

/** Consecutive resizes that drag the content along before suspecting a loop. */
const LOOP_STRIKES = 3;
/** How long a suspected loop is held still to see if the content moves alone. */
export const ARTIFACT_PROBE_MS = 300;
/** A vertical scrollbar narrows the viewport without a real layout change. */
const WIDTH_TOLERANCE = 24;
const RESPONSE_WINDOW_MS = 600;
const MAX_AUTO_RESUMES = 2;
const TRUST_MS = 2000;
const CACHE_LIMIT = 200;

export interface ArtifactSample {
	height: number;
	/** Viewport of the frame when the content was measured. */
	viewport?: number;
	width?: number;
	/** The user interacted with the frame since the previous sample. */
	interacted?: boolean;
}

export interface ArtifactSize {
	height: number;
	frozen: boolean;
}

export function clampArtifactHeight(value: number) {
	return Math.min(ARTIFACT_MAX_HEIGHT, Math.max(ARTIFACT_MIN_HEIGHT, Math.ceil(value)));
}

function positive(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/** Validates an untrusted size report from the sandboxed frame. */
export function parseArtifactSample(data: unknown): ArtifactSample | null {
	if (!data || typeof data !== 'object') return null;
	const { height, viewport, width, interacted } = data as Record<string, unknown>;
	if (!positive(height)) return null;
	const sample: ArtifactSample = { height: Math.min(height, 1e6) };
	if (positive(viewport) && positive(width)) {
		sample.viewport = Math.min(viewport, 1e5);
		sample.width = Math.min(width, 1e5);
	}
	if (interacted === true) sample.interacted = true;
	return sample;
}

const fillsViewport =
	/\d[sld]?v[hb]\b|(?:^|[\s;{"'])(?:min-)?height\s*:\s*100%|position\s*:\s*fixed|innerHeight/i;

export function initialArtifactHeight(html: string) {
	return fillsViewport.test(html) ? ARTIFACT_STAGE_HEIGHT : ARTIFACT_DEFAULT_HEIGHT;
}

const cache = new Map<string, ArtifactSize>();

export function artifactSizeKey(html: string) {
	// FNV-1a keeps keys small; documents can be up to 256 KiB.
	let hash = 0x811c9dc5;
	for (let i = 0; i < html.length; i++) {
		hash ^= html.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193);
	}
	return `${html.length}:${hash >>> 0}`;
}

/** Last settled size, so a remounted virtual turn keeps its height. */
export function cachedArtifactSize(key: string): ArtifactSize | undefined {
	return cache.get(key);
}

export function rememberArtifactSize(key: string, size: ArtifactSize) {
	cache.delete(key);
	cache.set(key, size);
	if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
}

export function clearArtifactSizes() {
	cache.clear();
}

type Measured = { height: number; viewport: number; width: number };

/**
 * Turns content measurements into a frame height.
 *
 * Content sized from the viewport, such as `innerHeight + 20`, follows every
 * resize of the frame. After a few such steps the sizer holds the frame still
 * (`probing`). Content that keeps changing on its own is just animating or
 * loading; content that stays put is a feedback loop and the height freezes.
 */
export function createArtifactSizer(initial: ArtifactSize) {
	let height = clampArtifactHeight(initial.height);
	let frozen = initial.frozen;
	let probing = false;
	let last: Measured | null = null;
	/** The measurement that caused the latest resize. */
	let cause: Measured | null = null;
	let movedAt = -Infinity;
	let strikes = 0;
	let slope = 0;
	let before = height;
	let resumes = 0;
	let trustedUntil = -Infinity;

	function release() {
		frozen = false;
		probing = false;
		strikes = 0;
		cause = null;
	}

	function apply(sample: Measured, now: number) {
		const next = clampArtifactHeight(sample.height);
		if (next !== height) {
			height = next;
			cause = sample;
			movedAt = now;
		}
		return height;
	}

	return {
		get size(): ArtifactSize {
			return { height, frozen };
		},
		get probing() {
			return probing;
		},
		/** Drops in-flight comparisons after the frame changes layout mode. */
		rebase() {
			probing = false;
			strikes = 0;
			cause = null;
			last = null;
		},
		/** Ends a probe in which the content stayed still. */
		confirm(now = Date.now()) {
			if (!probing || !last) return height;
			probing = false;
			frozen = true;
			strikes = 0;
			cause = null;
			movedAt = now;
			// Model the content as offset + slope * viewport.
			const fit = slope < 0.9 ? (last.height - slope * last.viewport) / (1 - slope) : NaN;
			height = clampArtifactHeight(
				fit >= ARTIFACT_MIN_HEIGHT && fit <= ARTIFACT_MAX_HEIGHT
					? fit
					: Math.max(ARTIFACT_STAGE_HEIGHT, before)
			);
			return height;
		},
		accept(sample: ArtifactSample, now = Date.now()): number {
			if (sample.viewport === undefined || sample.width === undefined) {
				height = clampArtifactHeight(sample.height);
				return height;
			}
			const current = {
				height: sample.height,
				viewport: sample.viewport,
				width: sample.width
			};
			const previous = last;
			last = current;
			const resized = !!previous && Math.abs(current.viewport - previous.viewport) >= 1;
			const changed = !!previous && Math.abs(current.height - previous.height) >= 1;

			if (
				sample.interacted ||
				(previous && Math.abs(current.width - previous.width) > WIDTH_TOLERANCE)
			) {
				release();
				resumes = 0;
				return apply(current, now);
			}

			if (frozen) {
				if (resized || !previous) {
					movedAt = now;
					return height;
				}
				if (!changed || now - movedAt < RESPONSE_WINDOW_MS || resumes >= MAX_AUTO_RESUMES) {
					return height;
				}
				resumes++;
				release();
				return apply(current, now);
			}

			if (probing) {
				if (resized || !changed) return height;
				release();
				trustedUntil = now + TRUST_MS;
				return apply(current, now);
			}
			if (now < trustedUntil) return apply(current, now);

			if (cause && now - movedAt <= RESPONSE_WINDOW_MS) {
				const dv = current.viewport - cause.viewport;
				const dc = current.height - cause.height;
				if (Math.abs(dv) >= 2) {
					// Scripts can answer a resize a moment later.
					if (Math.abs(dc) < 1) return height;
					const ratio = dc / dv;
					if (Math.abs(dc) >= 2 && ratio >= 0.25 && ratio <= 2.5) {
						if (strikes > 0 && Math.abs(ratio - slope) <= 0.25 * Math.max(1, slope)) {
							strikes++;
						} else {
							strikes = 1;
							before = clampArtifactHeight(cause.viewport);
						}
						slope = ratio;
						if (strikes >= LOOP_STRIKES) {
							probing = true;
							return height;
						}
						return apply(current, now);
					}
				} else if (Math.abs(dc) < 1) {
					return height;
				}
			}
			strikes = 0;
			cause = null;
			return apply(current, now);
		}
	};
}

/** Sizing for one mounted preview: restores, validates, times probes, and caches. */
export function createArtifactFit(html: string, onHeight: (height: number) => void) {
	const key = artifactSizeKey(html);
	const sizer = createArtifactSizer(
		cachedArtifactSize(key) ?? { height: initialArtifactHeight(html), frozen: false }
	);
	let probe: ReturnType<typeof setTimeout> | undefined;

	const commit = () => {
		rememberArtifactSize(key, sizer.size);
		onHeight(sizer.size.height);
	};
	const cancel = () => {
		clearTimeout(probe);
		probe = undefined;
	};

	return {
		initial: sizer.size.height,
		receive(data: unknown) {
			const sample = parseArtifactSample(data);
			if (!sample) return;
			sizer.accept(sample);
			commit();
			if (!sizer.probing) cancel();
			else
				probe ??= setTimeout(() => {
					probe = undefined;
					sizer.confirm();
					commit();
				}, ARTIFACT_PROBE_MS);
		},
		rebase() {
			cancel();
			sizer.rebase();
		},
		dispose: cancel
	};
}
