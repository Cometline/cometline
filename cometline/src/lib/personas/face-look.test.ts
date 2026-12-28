import { describe, expect, it } from 'vitest';
import { faceFrame, faceTarget } from './face-motion';
import { faceLook, lookEye } from './face-look';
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
					expect(eye.rx).toBeGreaterThan(1);
					expect(eye.ry).toBeGreaterThan(1.5);
				} else {
					expect(eye.d.startsWith('M')).toBe(true);
					expect(eye.width).toBeGreaterThan(0);
				}
			}
		}
	});
});
