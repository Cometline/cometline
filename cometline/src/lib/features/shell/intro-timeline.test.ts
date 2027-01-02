import { describe, expect, it } from 'vitest';
import { faceColor } from '#lib/personas/face-token.js';
import {
	clamp01,
	easeOut,
	INTRO_BEATS,
	INTRO_EXIT_MS,
	introAccent,
	introBackdrop,
	introCast,
	introExpression,
	introFlights,
	introLine,
	introPose,
	introStage,
	introTail,
	introTitle,
	seg,
	type IntroRole
} from './intro-timeline';

const guests = ['orb', 'minako', 'souma'];
const stage = introStage(960, 600);

describe('intro timeline helpers', () => {
	it('clamps progress into 0..1', () => {
		expect(clamp01(-0.5)).toBe(0);
		expect(clamp01(0.25)).toBe(0.25);
		expect(clamp01(2)).toBe(1);
	});

	it('normalizes elapsed time across a segment', () => {
		expect(seg(0, 100, 300)).toBe(0);
		expect(seg(200, 100, 300)).toBe(0.5);
		expect(seg(400, 100, 300)).toBe(1);
	});

	it('eases out with a cubic curve', () => {
		expect(easeOut(0)).toBe(0);
		expect(easeOut(0.5)).toBe(0.875);
		expect(easeOut(1)).toBe(1);
	});
});

describe('intro cast', () => {
	it('brings in the shipped guests on first launch', () => {
		expect(introCast('orb', ['orb'], guests)).toEqual([
			{ id: 'minako', role: 'left', installed: false },
			{ id: 'souma', role: 'right', installed: false },
			{ id: 'orb', role: 'lead', installed: true }
		]);
	});

	it('prefers installed personas and stops at two', () => {
		const cast = introCast('ada', ['orb', 'ada', 'bo', 'cy'], guests);
		expect(cast.map(({ id }) => id)).toEqual(['orb', 'bo', 'ada']);
		expect(cast.every(({ installed }) => installed)).toBe(true);
	});

	it('gives a lone companion the side that receives the handoff', () => {
		expect(introCast('orb', ['orb', 'ada'], guests).slice(0, 2)).toEqual([
			{ id: 'minako', role: 'left', installed: false },
			{ id: 'ada', role: 'right', installed: true }
		]);
	});

	it('takes the accent from the lead face when it reads as text', () => {
		expect(introAccent('f:ghost:orb', 'a')).toBe(faceColor('orb').fill);
		expect(introAccent('f:ghost:sand', 'a')).toBe(faceColor('cobalt').fill);
		expect(introAccent('', 'a')).toBe(faceColor('cobalt').fill);
	});
});

describe('intro scene', () => {
	it('opens on the full backdrop and settles to the resting opacity', () => {
		expect(introBackdrop(0).image).toBe(0);
		expect(introBackdrop(500).image).toBeGreaterThan(0.9);
		expect(introBackdrop(INTRO_BEATS.still).image).toBeCloseTo(0.38);
	});

	it('lands the comet as the lead before its eyes open', () => {
		expect(introPose('lead', 0, stage).opacity).toBe(0);
		expect(introPose('lead', 300, stage).x).toBeLessThan(480);
		const landed = introPose('lead', INTRO_BEATS.land, stage);
		expect(landed.x).toBe(480);
		expect(landed.eyes).toBe(0);
		expect(introPose('lead', 1700, stage).eyes).toBe(1);
	});

	it('shows companions only after the sparks arrive', () => {
		expect(introPose('left', 1700, stage).opacity).toBe(0);
		expect(introFlights(1900)).toHaveLength(1);
		expect(introPose('left', 2700, stage).size).toBeCloseTo(132);
	});

	it('sends a message out and brings a reply back', () => {
		expect(introFlights(INTRO_BEATS.handoff + 200)[0]?.message).toBe(true);
		expect(introExpression('right', 3500)).toBe('keen');
		expect(introFlights(INTRO_BEATS.reply + 200)[0]?.message).toBe(true);
		expect(introExpression('lead', 4400)).toBe('happy');
	});

	it('has a finished, quiet title card for reduced motion', () => {
		const title = introTitle(INTRO_BEATS.still);
		expect(title.letters.every((opacity) => opacity === 1)).toBe(true);
		expect(title.tagline).toBe(1);
		expect(introFlights(INTRO_BEATS.still)).toEqual([]);
		expect(introTail(INTRO_BEATS.still, stage)).toBeNull();
		for (const role of ['left', 'right', 'lead'] as IntroRole[]) {
			expect(introExpression(role, INTRO_BEATS.still)).toBe('curious');
			expect(introPose(role, INTRO_BEATS.still, stage).eyes).toBe(1);
		}
	});

	it('keeps every face inside a narrow window', () => {
		const narrow = introStage(480, 620);
		for (const role of ['left', 'right'] as IntroRole[]) {
			const pose = introPose(role, 3000, narrow);
			expect(pose.x - pose.size / 2).toBeGreaterThanOrEqual(0);
			expect(pose.x + pose.size / 2).toBeLessThanOrEqual(480);
		}
	});

	it('draws valid paths throughout', () => {
		for (let now = 0; now <= INTRO_BEATS.total; now += 37) {
			const drawn = JSON.stringify([
				introTail(now, stage),
				introLine(now),
				introFlights(now)
			]);
			expect(drawn).not.toContain('NaN');
		}
	});

	it('flies to a target on exit and fades without one', () => {
		const target = { x: 600, y: 200, size: 82 };
		const exit = { elapsed: INTRO_EXIT_MS, targets: { lead: target } };
		const lead = introPose('lead', INTRO_BEATS.total, stage, exit);
		expect(lead.x).toBeCloseTo(600);
		expect(lead.y).toBeCloseTo(200);
		expect(lead.size).toBeCloseTo(82);
		expect(introPose('left', INTRO_BEATS.total, stage, exit).opacity).toBe(0);
		expect(introBackdrop(INTRO_BEATS.total, exit).scene).toBe(0);
	});
});
