import { describe, expect, it } from 'vitest';

import {
	FACE_EXPRESSIONS,
	FACE_SHAPES,
	blinkWindow,
	faceToken,
	resolveAvatarToken,
	sanitizeAvatarToken,
	validAvatarToken
} from './face-token';

describe('resolveAvatarToken', () => {
	it('keeps an empty token as an image', () => {
		expect(resolveAvatarToken('', 'minako')).toEqual({ kind: 'image' });
		expect(resolveAvatarToken('   ', 'minako')).toEqual({ kind: 'image' });
		expect(resolveAvatarToken(null, 'minako')).toEqual({ kind: 'image' });
	});

	it('draws a known f token as that face', () => {
		expect(resolveAvatarToken('f:circle:curious', 'seed')).toEqual({
			kind: 'face',
			shape: 'circle',
			expression: 'curious',
			token: 'f:circle:curious'
		});
		expect(resolveAvatarToken(' f:ghost:curious ', 'seed').kind).toBe('face');
	});

	it('does not print an unknown f token', () => {
		const spec = resolveAvatarToken('f:nope:nope', 'alma');
		expect(spec.kind).toBe('face');
		if (spec.kind !== 'face') return;
		expect(spec.token.startsWith('f:')).toBe(true);
		expect(spec.token).not.toContain('nope');
		expect(FACE_SHAPES.some((shape) => shape.id === spec.shape)).toBe(true);
		expect(spec.expression).toBe('curious');
	});

	it('draws any other string as a glyph', () => {
		expect(resolveAvatarToken('🌙', 'seed')).toEqual({ kind: 'glyph', glyph: '🌙' });
		expect(resolveAvatarToken('/tmp/avatar.png', 'seed')).toEqual({
			kind: 'glyph',
			glyph: '/tmp/avatar.png'
		});
	});

	it('keeps a palette on the token and treats slate as the default paint', () => {
		expect(faceToken('circle', 'curious', 'berry')).toBe('f:circle:curious:berry');
		expect(resolveAvatarToken('f:droplet:curious:berry', 'seed')).toEqual({
			kind: 'face',
			shape: 'droplet',
			expression: 'curious',
			color: 'berry',
			token: 'f:droplet:curious:berry'
		});
		expect(resolveAvatarToken('f:drop:calm:berry', 'seed')).toMatchObject({
			shape: 'droplet',
			expression: 'curious'
		});
		expect(sanitizeAvatarToken('f:circle:curious:berry')).toBe('f:circle:curious:berry');
		expect(sanitizeAvatarToken('f:circle:curious:nope')).toBe('');
		expect(validAvatarToken('f:cloud:curious:berry')).toBe(true);
		expect(validAvatarToken('f:jellyfish:curious:berry')).toBe(true);
		expect(resolveAvatarToken('f:circle:orb', 'seed')).toMatchObject({
			shape: 'circle',
			expression: 'curious',
			color: 'orb'
		});
		expect(resolveAvatarToken('f:minako:cobalt', 'seed')).toMatchObject({
			shape: 'circle',
			expression: 'curious',
			color: 'cobalt',
			hair: 'minako'
		});
		expect(resolveAvatarToken('f:souma:cobalt', 'seed')).toMatchObject({
			shape: 'circle',
			expression: 'curious',
			color: 'cobalt',
			hair: 'souma'
		});
		expect(resolveAvatarToken('f:minako:sand', 'seed')).toMatchObject({
			shape: 'circle',
			color: 'cobalt',
			hair: 'minako',
			token: 'f:minako:curious:cobalt'
		});
		expect(sanitizeAvatarToken('f:souma:curious:cobalt')).toBe('f:souma:curious:cobalt');
	});

	it('stores blink as a paint substitute, not an expression', () => {
		expect(FACE_SHAPES).toHaveLength(14);
		expect(FACE_SHAPES.map((shape) => shape.id)).toEqual([
			'circle',
			'pebble',
			'squircle',
			'capsule',
			'triangle',
			'hexagon',
			'cloud',
			'droplet',
			'square',
			'diamond',
			'pentagon',
			'ghost',
			'jellyfish',
			'octopus'
		]);
		expect(FACE_EXPRESSIONS.map((expression) => expression.id)).toContain('curious');
		expect(FACE_EXPRESSIONS.map((expression) => expression.id)).not.toContain('blink');
		expect(faceToken('capsule', 'wink')).toBe('f:capsule:wink');
	});

	it('rejects a path stored as a token', () => {
		expect(sanitizeAvatarToken('f:circle:curious')).toBe('f:circle:curious');
		expect(sanitizeAvatarToken('f:orb:calm')).toBe('');
		expect(resolveAvatarToken('f:orb:calm', 'seed')).toMatchObject({ shape: 'circle' });
		expect(sanitizeAvatarToken('🌙')).toBe('🌙');
		expect(sanitizeAvatarToken('f:missing:nope')).toBe('');
		expect(sanitizeAvatarToken('/Users/tom/avatar.png')).toBe('');
		expect(sanitizeAvatarToken('a'.repeat(17))).toBe('');
	});

	it('blinks only inside a short window', () => {
		const open = blinkWindow('seed', 0);
		expect(open.blink).toBe(false);
		expect(open.waitMs).toBeGreaterThan(0);
		const shut = blinkWindow('seed', 10_000);
		expect(typeof shut.blink).toBe('boolean');
		expect(shut.waitMs).toBeGreaterThan(0);
		expect(shut.waitMs).toBeLessThanOrEqual(6600);
	});
});
