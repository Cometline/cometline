import { beforeEach, describe, expect, it } from 'vitest';
import {
	ARTIFACT_DEFAULT_HEIGHT,
	ARTIFACT_MAX_HEIGHT,
	ARTIFACT_MIN_HEIGHT,
	ARTIFACT_PROBE_MS,
	ARTIFACT_STAGE_HEIGHT,
	artifactSizeKey,
	cachedArtifactSize,
	clampArtifactHeight,
	clearArtifactSizes,
	createArtifactSizer,
	initialArtifactHeight,
	parseArtifactSample,
	rememberArtifactSize
} from './artifact-size';

/** Drives a sizer the way a frame does: every new height triggers a remeasure. */
function simulate(content: (viewport: number, step: number) => number, start = 240, steps = 40) {
	const sizer = createArtifactSizer({ height: start, frozen: false });
	let viewport = start;
	let now = 0;
	const seen: number[] = [];
	for (let step = 0; step < steps; step++) {
		now += 20;
		sizer.accept({ height: content(viewport, step), viewport, width: 600 }, now);
		if (sizer.probing) {
			now += ARTIFACT_PROBE_MS;
			sizer.confirm(now);
		}
		viewport = sizer.size.height;
		seen.push(viewport);
	}
	return { sizer, seen, height: viewport };
}

describe('artifact bounds', () => {
	it('clamps and rounds heights', () => {
		expect(clampArtifactHeight(10)).toBe(ARTIFACT_MIN_HEIGHT);
		expect(clampArtifactHeight(300.2)).toBe(301);
		expect(clampArtifactHeight(1e9)).toBe(ARTIFACT_MAX_HEIGHT);
	});

	it('rejects malformed reports and drops malformed extras', () => {
		for (const height of [0, -5, NaN, Infinity, '300', null, undefined, {}]) {
			expect(parseArtifactSample({ height })).toBeNull();
		}
		expect(parseArtifactSample(null)).toBeNull();
		expect(parseArtifactSample('300')).toBeNull();
		expect(parseArtifactSample({ height: 300, viewport: 'x', width: 5 })).toEqual({
			height: 300
		});
		expect(
			parseArtifactSample({ height: 300, viewport: 240, width: 600, interacted: 'yes' })
		).toEqual({ height: 300, viewport: 240, width: 600 });
	});

	it('reserves more room for layouts that fill the viewport', () => {
		expect(initialArtifactHeight('<p>Hello</p>')).toBe(ARTIFACT_DEFAULT_HEIGHT);
		expect(initialArtifactHeight('<style>body{min-height:100vh}</style>')).toBe(
			ARTIFACT_STAGE_HEIGHT
		);
		expect(initialArtifactHeight('<style>html,body{height: 100%}</style>')).toBe(
			ARTIFACT_STAGE_HEIGHT
		);
	});
});

describe('artifact sizer', () => {
	it('fits content within bounds', () => {
		expect(simulate(() => 320).height).toBe(320);
		expect(simulate(() => 20).height).toBe(ARTIFACT_MIN_HEIGHT);
		expect(simulate(() => 5000).height).toBe(ARTIFACT_MAX_HEIGHT);
	});

	it('follows growth and shrinkage', () => {
		const { height, sizer } = simulate((_, step) => (step < 5 ? 500 : 150));
		expect(height).toBe(150);
		expect(sizer.size.frozen).toBe(false);
	});

	it('stops content that always exceeds the viewport', () => {
		const { height, seen, sizer } = simulate((viewport) => viewport + 20, 400);
		expect(sizer.size.frozen).toBe(true);
		expect(height).toBe(ARTIFACT_STAGE_HEIGHT);
		expect(Math.max(...seen)).toBeLessThan(ARTIFACT_MAX_HEIGHT);
		expect(new Set(seen.slice(10)).size).toBe(1);
	});

	it('stops content that is a fraction of the viewport from collapsing', () => {
		const { height, sizer } = simulate((viewport) => viewport / 2, 400);
		expect(sizer.size.frozen).toBe(true);
		expect(height).toBe(ARTIFACT_STAGE_HEIGHT);
	});

	it('settles on the fitting height when one exists', () => {
		const { height } = simulate((viewport) => 200 + viewport / 2, 240);
		expect(height).toBeGreaterThanOrEqual(399);
		expect(height).toBeLessThanOrEqual(401);
	});

	it('catches scripts that answer a resize late', () => {
		const sizer = createArtifactSizer({ height: 400, frozen: false });
		let now = 0;
		let content = 430;
		for (let i = 0; i < 10 && !sizer.size.frozen; i++) {
			const viewport = sizer.size.height;
			sizer.accept({ height: content, viewport, width: 600 }, (now += 100));
			if (sizer.probing) sizer.confirm((now += ARTIFACT_PROBE_MS));
			sizer.accept({ height: content, viewport: sizer.size.height, width: 600 }, (now += 16));
			content = sizer.size.height + 30;
		}
		expect(sizer.size).toEqual({ height: 400, frozen: true });
	});

	it('keeps following content that grows on its own', () => {
		const sizer = createArtifactSizer({ height: 100, frozen: false });
		let now = 0;
		for (let content = 130; content <= 520; content += 30) {
			sizer.accept({ height: content, viewport: sizer.size.height, width: 600 }, (now += 50));
		}
		expect(sizer.size).toEqual({ height: 520, frozen: false });
	});

	it('resumes after user interaction, a width change, or later independent growth', () => {
		const loop = () => simulate((viewport) => viewport + 20, 400).sizer;
		const at = 100_000;

		const clicked = loop();
		expect(
			clicked.accept({ height: 550, viewport: 400, width: 600, interacted: true }, at)
		).toBe(550);

		const narrowed = loop();
		expect(narrowed.accept({ height: 500, viewport: 400, width: 320 }, at)).toBe(500);

		const later = loop();
		expect(later.accept({ height: 480, viewport: 400, width: 600 }, at)).toBe(480);
	});

	it('restores a frozen size after remounting', () => {
		const sizer = createArtifactSizer({ height: 400, frozen: true });
		expect(sizer.accept({ height: 420, viewport: 400, width: 600 }, 0)).toBe(400);
	});
});

describe('artifact size cache', () => {
	beforeEach(clearArtifactSizes);

	it('remembers sizes per document and evicts the oldest', () => {
		const key = artifactSizeKey('<p>one</p>');
		expect(key).not.toBe(artifactSizeKey('<p>two</p>'));
		rememberArtifactSize(key, { height: 333, frozen: false });
		expect(cachedArtifactSize(artifactSizeKey('<p>one</p>'))?.height).toBe(333);
		for (let i = 0; i < 250; i++) rememberArtifactSize(`k${i}`, { height: 100, frozen: false });
		expect(cachedArtifactSize(key)).toBeUndefined();
	});
});
