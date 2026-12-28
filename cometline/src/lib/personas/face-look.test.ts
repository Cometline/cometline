import { describe, expect, it } from 'vitest';
import { faceFrame, faceTarget } from './face-motion';
import { faceLook, lookEye, lookMouth } from './face-look';
import { FACE_EXPRESSIONS } from './face-token';

describe('face looks', () => {
	it('maps only the catalog palettes onto a costume', () => {
		expect(faceLook('minako')?.id).toBe('minako');
		expect(faceLook('souma')?.id).toBe('souma');
		expect(faceLook('cobalt')).toBeUndefined();
		expect(faceLook('orb')).toBeUndefined();
	});

	it('keeps every expression eye finite and friendly', () => {
		for (const expression of FACE_EXPRESSIONS) {
			const frame = faceFrame(
				faceTarget('circle', expression.id, false),
				{ phase: 0, turn: 0 },
				'minako'
			);
			for (const stroke of frame.eyes) {
				const eye = lookEye(stroke);
				expect(JSON.stringify(eye)).not.toMatch(/NaN|Infinity/);
				if (eye.kind === 'open') {
					expect(eye.rx).toBeGreaterThan(2);
					expect(eye.ry).toBeGreaterThan(2.2);
				} else {
					expect(eye.d.startsWith('M')).toBe(true);
					expect(eye.width).toBeGreaterThan(0);
				}
			}
		}
	});

	it('gives looks a friendly mouth for idle, surprise, notify, and sleep', () => {
		expect(lookMouth('curious').kind).toBe('smile');
		expect(lookMouth('happy').kind).toBe('smile');
		expect(lookMouth('wow').kind).toBe('o');
		expect(lookMouth('wink').kind).toBe('o');
		expect(lookMouth('doze').kind).toBe('line');
	});
});
