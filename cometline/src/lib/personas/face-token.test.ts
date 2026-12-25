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
		expect(resolveAvatarToken('f:orb:calm', 'seed')).toEqual({
			kind: 'face',
			shape: 'orb',
			expression: 'calm',
			token: 'f:orb:calm'
		});
		expect(resolveAvatarToken(' f:shield:curio ', 'seed').kind).toBe('face');
	});

	it('does not print an unknown f token', () => {
		const spec = resolveAvatarToken('f:nope:nope', 'alma');
		expect(spec.kind).toBe('face');
		if (spec.kind !== 'face') return;
		expect(spec.token.startsWith('f:')).toBe(true);
		expect(spec.token).not.toContain('nope');
		expect(FACE_SHAPES.some((shape) => shape.id === spec.shape)).toBe(true);
		expect(spec.expression).toBe('calm');
	});

	it('draws any other string as a glyph', () => {
		expect(resolveAvatarToken('🌙', 'seed')).toEqual({ kind: 'glyph', glyph: '🌙' });
		expect(resolveAvatarToken('/tmp/avatar.png', 'seed')).toEqual({
			kind: 'glyph',
			glyph: '/tmp/avatar.png'
		});
	});

	it('keeps a palette on the token and treats slate as the default paint', () => {
		expect(faceToken('orb', 'calm', 'berry')).toBe('f:orb:calm:berry');
		expect(resolveAvatarToken('f:drop:calm:berry', 'seed')).toEqual({
			kind: 'face',
			shape: 'drop',
			expression: 'calm',
			color: 'berry',
			token: 'f:drop:calm:berry'
		});
		expect(sanitizeAvatarToken('f:orb:calm:berry')).toBe('f:orb:calm:berry');
		expect(sanitizeAvatarToken('f:orb:calm:nope')).toBe('');
		expect(validAvatarToken('f:cloud:curio:berry')).toBe(true);
	});

	it('stores blink as a paint substitute, not an expression', () => {
		expect(FACE_SHAPES).toHaveLength(12);
		expect(FACE_EXPRESSIONS).toHaveLength(8);
		expect(FACE_EXPRESSIONS.map((expression) => expression.id)).not.toContain('blink');
		expect(faceToken('pill', 'wink')).toBe('f:pill:wink');
	});

	it('rejects a path stored as a token', () => {
		expect(sanitizeAvatarToken('f:orb:calm')).toBe('f:orb:calm');
		expect(sanitizeAvatarToken('🌙')).toBe('🌙');
		expect(sanitizeAvatarToken('f:missing:nope')).toBe('f:orb:calm');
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
