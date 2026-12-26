import { describe, expect, it, vi } from 'vitest';
import {
	STROKE_SIZE,
	STROKES,
	createFaceMotion,
	faceFrame,
	faceTarget,
	sampleOutline
} from './face-motion';
import { FACE_EXPRESSIONS, FACE_SHAPES } from './face-token';

const FRAME = 1 / 60;
const LONGEST_JUMP = 1.6;

function largestJump(a: Float64Array, b: Float64Array, count: number) {
	let jump = 0;
	for (let i = 0; i < count; i += 1) jump = Math.max(jump, Math.abs(a[i]! - b[i]!));
	return jump;
}

describe('face motion', () => {
	it('samples every outline clockwise from the top so a morph cannot twist', () => {
		for (const { id } of FACE_SHAPES) {
			const points = sampleOutline(id);
			expect(Math.abs(points[0]! - 16), id).toBeLessThan(0.6);
			expect(points[1]!, id).toBeLessThan(16);
			let area = 0;
			for (let i = 0; i < points.length; i += 2) {
				const j = (i + 2) % points.length;
				area += points[i]! * points[j + 1]! - points[j]! * points[i + 1]!;
			}
			expect(area, id).toBeGreaterThan(0);
		}
	});

	it('gives every expression a finite frame on every shape', () => {
		for (const shape of FACE_SHAPES) {
			for (const expression of FACE_EXPRESSIONS) {
				const frame = faceFrame(
					faceTarget(shape.id, expression.id, true),
					{ phase: 0.3, turn: 0.2 },
					'orb'
				);
				expect(JSON.stringify(frame)).not.toMatch(/NaN|Infinity|null/);
			}
		}
	});

	it('changes the silhouette for an action, not only the eyes', () => {
		const rest = faceTarget('circle', 'curious', false);
		const outline = sampleOutline('circle').length;
		expect(largestJump(rest, faceTarget('circle', 'thinking', true), outline)).toBeGreaterThan(
			1
		);
	});

	it('draws the writing pen as a nib, not a third bar', () => {
		const frame = faceFrame(
			faceTarget('circle', 'writing', true),
			{ phase: 0, turn: 0 },
			'pen'
		);
		expect(frame.marks[2]?.d).toContain('Z');
		expect(frame.marks[0]?.d).not.toContain('Z');
	});

	it('scribbles one wavy line with the pen tip moving back and forth along it', () => {
		const target = faceTarget('circle', 'writing', true);
		const frameAt = (phase: number) => faceFrame(target, { phase, turn: 0 }, 'pen');
		const points = (d: string) =>
			[...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(
				(match) => [Number(match[1]), Number(match[2])] as [number, number]
			);

		const line = points(frameAt(0).marks[0]!.d);
		const ys = line.map(([, y]) => y);
		expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(1);
		expect(frameAt(0).marks[1]?.width).toBe(0);

		const tipAt = (phase: number) => points(frameAt(phase).marks[2]!.d)[3]!;
		const tips = [0, 0.25, 0.5, 0.75, 1].map(tipAt);
		expect(tips[0]![0]).toBeGreaterThan(tips[1]![0]);
		expect(tips[1]![0]).toBeGreaterThan(tips[2]![0]);
		expect(tips[3]![0]).toBeGreaterThan(tips[2]![0]);
		expect(tips[4]).toEqual(tips[0]);

		const tip = tipAt(0.25);
		const nearLine = Math.min(
			...line.slice(1).map((b, i) => {
				const a = line[i]!;
				const dx = b[0] - a[0];
				const dy = b[1] - a[1];
				const along = Math.max(
					0,
					Math.min(1, ((tip[0] - a[0]) * dx + (tip[1] - a[1]) * dy) / (dx * dx + dy * dy))
				);
				return Math.hypot(tip[0] - a[0] - dx * along, tip[1] - a[1] - dy * along);
			})
		);
		expect(nearLine).toBeLessThan(0.03);
	});

	it('moves between interrupted actions without a cut, then comes to rest', () => {
		const motion = createFaceMotion(faceTarget('circle', 'curious', false));
		const outline = sampleOutline('circle').length;
		for (const expression of [
			'thinking',
			'keen',
			'swirl',
			'writing',
			'happy',
			'wow'
		] as const) {
			motion.retarget(faceTarget('circle', expression, true));
			for (let i = 0; i < 9; i += 1) {
				const before = Float64Array.from(motion.value);
				expect(motion.step(FRAME)).toBe(true);
				expect(largestJump(before, motion.value, outline)).toBeLessThan(LONGEST_JUMP);
			}
		}
		const rest = faceTarget('circle', 'curious', false);
		motion.retarget(rest);
		let frames = 0;
		while (motion.step(FRAME) && frames < 600) frames += 1;
		expect(frames).toBeLessThan(400);
		expect(largestJump(motion.value, rest, rest.length)).toBeLessThan(0.02);
		expect(motion.clock.turn).toBeCloseTo(Math.round(motion.clock.turn), 2);
	});

	it('resumes a hidden running face from the pose it left, not from rest', () => {
		const seed = 'orb:sess-running';
		const first = createFaceMotion(faceTarget('circle', 'curious', false), seed);
		first.retarget(faceTarget('circle', 'thinking', true));
		for (let i = 0; i < 40; i += 1) first.step(FRAME);
		first.park();
		const parked = faceFrame(first.value, first.clock, seed);

		// Switching space or session unmounts this face. Coming back must not
		// replay the morph from the resting pose.
		const again = createFaceMotion(faceTarget('circle', 'curious', false), seed);
		const restarted = faceFrame(again.value, again.clock, seed);
		expect(restarted.body).toBe(parked.body);
		expect(restarted.turn).toBe(parked.turn);
		expect(restarted.eyes).toEqual(parked.eyes);
	});

	it('keeps a hidden running face moving while the profile is away', () => {
		let now = 1_000;
		vi.spyOn(Date, 'now').mockImplementation(() => now);
		const seed = 'orb:sess-away';
		const first = createFaceMotion(faceTarget('circle', 'curious', false), seed);
		first.retarget(faceTarget('circle', 'thinking', true));
		for (let i = 0; i < 8; i += 1) first.step(FRAME);
		const left = faceFrame(first.value, first.clock, seed);
		first.park();

		now = 1_800;
		const again = createFaceMotion(faceTarget('circle', 'curious', false), seed);
		const back = faceFrame(again.value, again.clock, seed);
		expect(back.body).not.toBe(left.body);
		// Still on the way to thinking, not snapped back to the rest pose.
		expect(back.body).not.toBe(
			faceFrame(faceTarget('circle', 'curious', false), again.clock, seed).body
		);
		vi.restoreAllMocks();
	});

	it('lets the eyes come home before the borrowed silhouette', () => {
		const motion = createFaceMotion(faceTarget('circle', 'thinking', true));
		for (let i = 0; i < 30; i += 1) motion.step(FRAME);
		const outline = sampleOutline('circle').length;
		const eyes = STROKES + STROKE_SIZE * 2;
		const borrowed = largestJump(motion.value, faceTarget('circle', 'curious', false), outline);
		motion.retarget(faceTarget('circle', 'curious', false));
		for (let i = 0; i < 24; i += 1) motion.step(FRAME);
		const home = faceTarget('circle', 'curious', false);
		const eyesLeft = largestJump(
			motion.value.subarray(STROKES, eyes),
			home.subarray(STROKES, eyes),
			eyes - STROKES
		);
		const shapeLeft = largestJump(motion.value, home, outline);
		expect(eyesLeft).toBeLessThan(0.4);
		expect(shapeLeft).toBeGreaterThan(borrowed * 0.35);
		let frames = 0;
		while (largestJump(motion.value, home, outline) > 0.05 && frames < 600) {
			motion.step(FRAME);
			frames += 1;
		}
		expect(frames).toBeGreaterThan(100);
		expect(frames).toBeLessThan(240);
	});
});
