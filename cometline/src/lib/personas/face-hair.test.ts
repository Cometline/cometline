import { describe, expect, it } from 'vitest';

import { faceHair, faceHairId, hairAnchor } from './face-hair';
import { resolveAvatarToken } from './face-token';

describe('face hair', () => {
	it('keys Minako and Souma hair and leaves Orb bare', () => {
		const minako = resolveAvatarToken('f:minako:cobalt', 'minako');
		const souma = resolveAvatarToken('f:circle:cobalt', 'souma:chat');
		const orb = resolveAvatarToken('f:circle:cobalt', 'orb');
		expect(minako.kind === 'face' && faceHairId(minako, 'minako')).toBe('minako');
		expect(souma.kind === 'face' && faceHairId(souma, 'souma:chat')).toBe('souma');
		expect(orb.kind === 'face' && faceHairId(orb, 'orb')).toBeUndefined();
	});

	it('keeps Minako locks long and Souma hair short', () => {
		expect(faceHair('minako').locks).toHaveLength(2);
		expect(faceHair('souma').locks).toHaveLength(0);
		expect(faceHair('minako').cap).toContain('14.0');
		expect(faceHair('souma').cap).toContain('14.2');
	});

	it('anchors hair to the top of the current body', () => {
		expect(hairAnchor('M16 3.6 C22 3.6 28 9 28 16')).toBe(0);
		expect(hairAnchor('M16 5.6 C22 5.6 28 10 28 16')).toBe(2);
	});
});
