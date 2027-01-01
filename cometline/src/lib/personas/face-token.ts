import { DEFAULT_FACE_EXPRESSION } from './face-action';

const SEEDED_SHAPES = [
	{
		id: 'circle',
		label: 'Circle',
		eyeY: 16,
		eyeScale: 1,
		path: 'M16 3.6 C22.85 3.6 28.4 9.15 28.4 16 C28.4 22.85 22.85 28.4 16 28.4 C9.15 28.4 3.6 22.85 3.6 16 C3.6 9.15 9.15 3.6 16 3.6 Z'
	},
	{
		id: 'pebble',
		label: 'Pebble',
		eyeY: 16.8,
		eyeScale: 1,
		path: 'M16 5.6 C23.6 5.6 29.4 10.2 29.4 17.0 C29.4 23.4 24.8 27.2 16 27.2 C7.2 27.2 2.6 23.4 2.6 17.0 C2.6 10.2 8.4 5.6 16 5.6 Z'
	},
	{
		id: 'squircle',
		label: 'Squircle',
		eyeY: 16,
		eyeScale: 1,
		path: 'M16 3.8 C24.8 3.8 28.2 7.2 28.2 16 C28.2 24.8 24.8 28.2 16 28.2 C7.2 28.2 3.8 24.8 3.8 16 C3.8 7.2 7.2 3.8 16 3.8 Z'
	},
	{
		id: 'capsule',
		label: 'Capsule',
		eyeY: 15,
		eyeScale: 0.94,
		path: 'M16 3.0 C21.41 3.0 25.8 7.39 25.8 12.8 L25.8 19.2 C25.8 24.61 21.41 29.0 16 29.0 C10.59 29.0 6.2 24.61 6.2 19.2 L6.2 12.8 C6.2 7.39 10.59 3.0 16 3.0 Z'
	},
	{
		id: 'triangle',
		label: 'Triangle',
		eyeY: 19,
		eyeScale: 0.74,
		path: 'M16 3.2 L28.2 27.4 L3.8 27.4 Z'
	},
	{
		id: 'hexagon',
		label: 'Hexagon',
		eyeY: 16,
		eyeScale: 0.96,
		path: 'M13.6 4.2 C15.1 3.3 16.9 3.3 18.4 4.2 L25.6 8.4 C27.1 9.3 28.0 10.9 28.0 12.6 L28.0 19.4 C28.0 21.1 27.1 22.7 25.6 23.6 L18.4 27.8 C16.9 28.7 15.1 28.7 13.6 27.8 L6.4 23.6 C4.9 22.7 4.0 21.1 4.0 19.4 L4.0 12.6 C4.0 10.9 4.9 9.3 6.4 8.4 Z'
	},
	{
		id: 'cloud',
		label: 'Cloud',
		eyeY: 18,
		eyeScale: 0.92,
		path: 'M16 5.8 C19.9 5.8 22.9 8.4 23.4 12.0 C26.8 12.3 29.2 14.9 29.2 18.4 C29.2 22.4 26.2 25.4 22.0 25.4 L10.0 25.4 C5.8 25.4 2.8 22.4 2.8 18.4 C2.8 14.9 5.2 12.3 8.6 12.0 C9.1 8.4 12.1 5.8 16 5.8 Z'
	},
	{
		id: 'droplet',
		label: 'Droplet',
		eyeY: 19.1,
		eyeScale: 0.9,
		path: 'M16 3.6 C17.8 3.6 27.2 12.4 27.2 19.2 C27.2 24.9 22.4 28.8 16 28.8 C9.6 28.8 4.8 24.9 4.8 19.2 C4.8 12.4 14.2 3.6 16 3.6 Z'
	},
	{
		id: 'square',
		label: 'Square',
		eyeY: 16,
		eyeScale: 0.92,
		path: 'M6.2 6.2 H25.8 V25.8 H6.2 Z'
	},
	{
		id: 'diamond',
		label: 'Diamond',
		eyeY: 16,
		eyeScale: 0.88,
		path: 'M16 3.4 C19.6 3.4 28.6 12.4 28.6 16.0 C28.6 19.6 19.6 28.6 16.0 28.6 C12.4 28.6 3.4 19.6 3.4 16.0 C3.4 12.4 12.4 3.4 16 3.4 Z'
	},
	{
		id: 'pentagon',
		label: 'Pentagon',
		eyeY: 16.6,
		eyeScale: 0.86,
		path: 'M16 3.4 L27.6 12.2 L23.2 27.2 L8.8 27.2 L4.4 12.2 Z'
	},
	{
		id: 'ghost',
		label: 'Ghost',
		eyeY: 14.2,
		eyeScale: 0.92,
		path: 'M16 3.6 C22.6 3.6 27.4 8.2 27.4 14.4 L27.4 24.6 C27.4 25.4 26.4 25.8 25.8 25.2 C24.6 24.0 23.2 24.6 22.2 25.6 C21.2 26.6 19.8 26.0 18.8 24.8 C17.8 23.6 16.4 24.2 15.4 25.4 C14.4 26.6 13.0 26.0 12.0 24.8 C11.0 23.6 9.6 24.2 8.6 25.4 C7.8 26.4 6.6 25.8 6.6 24.8 L6.6 14.4 C6.6 8.2 9.4 3.6 16 3.6 Z'
	},
	{
		id: 'jellyfish',
		label: 'Jellyfish',
		eyeY: 12.8,
		eyeScale: 0.84,
		path: 'M16 3.4 C22.8 3.4 27.6 8.0 27.6 13.6 C27.6 16.2 25.8 17.6 23.6 17.6 C22.2 17.6 21.2 18.6 21.2 20.2 L21.2 26.4 C21.2 27.4 19.8 27.8 19.2 26.8 L18.2 24.8 C17.6 23.6 16.4 24.2 16 25.6 C15.6 24.2 14.4 23.6 13.8 24.8 L12.8 26.8 C12.2 27.8 10.8 27.4 10.8 26.4 L10.8 20.2 C10.8 18.6 9.8 17.6 8.4 17.6 C6.2 17.6 4.4 16.2 4.4 13.6 C4.4 8.0 9.2 3.4 16 3.4 Z'
	},
	{
		id: 'octopus',
		label: 'Octopus',
		eyeY: 13.6,
		eyeScale: 0.86,
		path: 'M16 4.2 C22.4 4.2 27.2 8.6 27.2 14.2 C27.2 17.4 25.2 19.2 22.8 19.2 C21.6 19.2 20.8 20.2 21.2 21.6 C21.8 23.6 20.6 25.8 18.8 26.6 C17.4 27.2 16.2 26.2 16 24.8 C15.8 26.2 14.6 27.2 13.2 26.6 C11.4 25.8 10.2 23.6 10.8 21.6 C11.2 20.2 10.4 19.2 9.2 19.2 C6.8 19.2 4.8 17.4 4.8 14.2 C4.8 8.6 9.6 4.2 16 4.2 Z'
	}
] as const;

export const FACE_SHAPES = [
	...SEEDED_SHAPES,
	{
		id: 'minako',
		label: 'Minako',
		eyeY: 16.4,
		eyeScale: 0.97,
		path: 'M16 3.8 C21 0.6 27 4.6 26 9 C33 12 24 16.6 29.5 19 C31.2 21 28.7 23.6 26 22 C26 24.8 29 25.6 31 23 C31 29.4 23.4 31.5 21 26 C18.8 29 13 29 10.5 26 C7.5 32 0 29 0.9 22.8 C3.4 25.7 6 24.3 6 21.8 C1.2 23.3 0 18.8 3.5 16.4 C6.3 14 0 11 5.4 8.1 C6 3.1 12 0.1 16 3.8 Z',
		shade: 'M0 12 C9 15 1 21 9 20 C6 24 9 27 12 24 C8 32 0 31 0 25 Z M32 13 C24 13 30 20 23 21 C26 24 22 26 20 25 C24 32 31 31 32 25 Z',
		shine: 'M5 12 C6 5 10 4 15 5 C9 6 10 10 5 12 M19 5 C25 5 26 12 25 14 C24 8 21 9 19 5 M2 26 Q7 28 7 23 Q8 29 2 26'
	},
	{
		id: 'souma',
		label: 'Souma',
		eyeY: 16.8,
		eyeScale: 0.96,
		path: 'M16 3.8 C19 3.3 21 1.5 22 0.8 C23 3 21 5.2 20 6.1 C23 3.6 27 3.5 29 4.8 L24 8 C28 7.6 29 10 31 14 L26.6 12.3 C30.5 18.8 26.5 28.1 16 28.1 C7.6 28.1 3.1 22.5 4 15 L1 17 C2 11.8 4 8.8 9 7.8 L3.5 6.4 C8 3 12 3.2 16 3.8 Z',
		shade: 'M20 4 C18 10 11 13 3 14 C11 16 20 13 20 4 M20 5 Q21 13 29 14 L30 19 Q20 14 20 5',
		shine: 'M19 4 C16 5 9 4 5 12 C11 8 16 10 19 4 M22 7 Q26 7 27 11 Q24 10 22 7'
	}
] as const;

export const FACE_EXPRESSIONS = [
	{ id: 'calm', label: 'Calm' },
	{ id: 'happy', label: 'Happy' },
	{ id: 'wink', label: 'Wink' },
	{ id: 'keen', label: 'Keen' },
	{ id: 'focus', label: 'Focus' },
	{ id: 'wow', label: 'Wide-eyed' },
	{ id: 'doze', label: 'Sleepy' },
	{ id: 'curious', label: 'Curious' },
	{ id: 'thinking', label: 'Thinking' },
	{ id: 'swirl', label: 'Swirl' },
	{ id: 'wide', label: 'Wide' },
	{ id: 'writing', label: 'Writing' },
	{ id: 'link', label: 'Link' },
	{ id: 'listen', label: 'Listen' }
] as const;

export type FaceShapeId = (typeof FACE_SHAPES)[number]['id'];

const LEGACY_SHAPE_IDS: Record<string, FaceShapeId> = {
	orb: 'circle',
	pill: 'capsule',
	drop: 'droplet',
	hex: 'hexagon'
};
export type FaceExpressionId = (typeof FACE_EXPRESSIONS)[number]['id'];
/** Charcoal for the pen line and the marks around a face. */
export const FACE_INK = '#35302b';
export const FACE_COLORS = [
	{ id: 'slate', label: 'Charcoal', fill: '#5b554e', eye: '#faf5ea' },
	{ id: 'ocean', label: 'Tide', fill: '#64808a', eye: '#faf5ea' },
	{ id: 'iris', label: 'Fig', fill: '#84667a', eye: '#faf5ea' },
	{ id: 'berry', label: 'Rosewood', fill: '#a65a5a', eye: '#faf5ea' },
	{ id: 'amber', label: 'Ochre', fill: '#b57f36', eye: '#faf5ea' },
	{ id: 'pine', label: 'Olive', fill: '#757b4b', eye: '#faf5ea' },
	{ id: 'sand', label: 'Sand', fill: '#dcc8a4', eye: '#35302b' },
	{ id: 'cobalt', label: 'Cobalt', fill: '#2864c4', eye: '#ffffff' },
	{ id: 'orb', label: 'Terracotta', fill: '#c8694a', eye: '#faf5ea' }
] as const;
export type FaceColorId = (typeof FACE_COLORS)[number]['id'];
export const PERSONA_AVATAR_MAX_BYTES = 20 * 1024 * 1024;

export function faceColor(id?: string) {
	return FACE_COLORS.find((color) => color.id === id) ?? FACE_COLORS[0];
}

export type FaceSpec = {
	kind: 'face';
	shape: FaceShapeId;
	expression: FaceExpressionId;
	color?: FaceColorId;
	token: string;
};

export type GlyphSpec = { kind: 'glyph'; glyph: string };

export type AvatarSpec = FaceSpec | GlyphSpec | { kind: 'image' };

export function hashSeed(seed: string): number {
	let hash = 2166136261;
	for (let i = 0; i < seed.length; i += 1) {
		hash ^= seed.charCodeAt(i);
		hash = Math.imul(hash, 16777619);
	}
	return hash >>> 0;
}

export function defaultFaceShape(seed: string): FaceShapeId {
	if (!seed) return FACE_SHAPES[0].id;
	return SEEDED_SHAPES[hashSeed(seed) % SEEDED_SHAPES.length].id;
}

export function faceToken(
	shape: FaceShapeId,
	expression: FaceExpressionId,
	color?: FaceColorId
): string {
	return `f:${shape}:${expression}${color && color !== 'slate' ? `:${color}` : ''}`;
}

export function isFaceToken(value: string): boolean {
	return value.trim().startsWith('f:');
}

export function sanitizeAvatarToken(raw: unknown): string {
	const value = typeof raw === 'string' ? raw.trim() : '';
	if (!value || value.length > (isFaceToken(value) ? 40 : 16) || /[/\\\p{Cc}]/u.test(value))
		return '';
	if (isFaceToken(value)) {
		const parts = value.split(':');
		if (parts.length > 4 || (parts.length === 4 && faceColor(parts[3]).id !== parts[3]))
			return '';
	}
	const spec = resolveAvatarToken(value, '');
	if (spec.kind === 'face') {
		const [shapeId = '', expressionId = ''] = value.slice(2).split(':');
		if (shapeById(shapeId)?.id !== shapeId) return '';
		if (
			value.split(':').length === 3 &&
			expressionId !== 'slate' &&
			faceColor(expressionId).id === expressionId
		)
			return value;
		if (!expressionById(expressionId)) return '';
		return spec.token;
	}
	if (spec.kind === 'glyph') return spec.glyph;
	return '';
}

// A known face may be rewritten (curio becomes curious). Anything that
// sanitizes to empty is not a face and must not be stored.
export function validAvatarToken(raw: unknown): boolean {
	if (typeof raw !== 'string') return false;
	const value = raw.trim();
	if (!value) return true;
	const sanitized = sanitizeAvatarToken(value);
	return sanitized !== '' && (!value.startsWith('f:') || sanitized.startsWith('f:'));
}

export function shapeById(id: string) {
	const mapped = LEGACY_SHAPE_IDS[id] ?? id;
	return FACE_SHAPES.find((shape) => shape.id === mapped);
}

export function expressionById(id: string) {
	const mapped = id === 'curio' ? 'curious' : id;
	return FACE_EXPRESSIONS.find((expression) => expression.id === mapped);
}

export function resolveAvatarToken(raw: string | null | undefined, seed: string): AvatarSpec {
	const value = (raw ?? '').trim();
	if (!value) return { kind: 'image' };
	if (!value.startsWith('f:')) return { kind: 'glyph', glyph: value };
	const [shapeId = '', second = '', third] = value.slice(2).split(':');
	const shape = shapeById(shapeId)?.id ?? defaultFaceShape(seed);
	const colorInSecond = !third && faceColor(second).id === second && second !== 'slate';
	const expressionId = colorInSecond ? '' : second;
	const colorId = colorInSecond ? second : third;
	const stored = expressionById(expressionId)?.id;
	const expression = !stored || stored === 'calm' ? DEFAULT_FACE_EXPRESSION : stored;
	const color = faceColor(colorId).id;
	return {
		kind: 'face',
		shape,
		expression,
		...(color === 'slate' ? {} : { color }),
		token: faceToken(shape, expression, color)
	};
}

export function blinkWindow(seed: string, now = Date.now()): { blink: boolean; waitMs: number } {
	const cycle = 3300 + (hashSeed(`${seed}:blink`) % 1300);
	const duration = 200;
	const phase = (hashSeed(`${seed}:phase`) % cycle) + now;
	const pos = ((phase % cycle) + cycle) % cycle;
	if (pos >= cycle - duration) return { blink: true, waitMs: cycle - pos };
	return { blink: false, waitMs: cycle - duration - pos };
}
