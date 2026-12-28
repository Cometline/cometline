import type { FaceColorId } from './face-token';

/**
 * Print texture per palette. Marks are closed tapered fills, never strokes, so
 * they pinch at both ends like a dry pen. They gather at the edges and leave
 * the middle empty for the eyes.
 */
type Texture = { dark: string; light: string };

const n = (value: number) => Math.round(value * 100) / 100;

function hair(x: number, y: number, length: number, degrees: number, bend: number, width: number) {
	const angle = (degrees * Math.PI) / 180;
	const cos = Math.cos(angle);
	const sin = Math.sin(angle);
	const at = (along: number, across: number) =>
		`${n(x + cos * along - sin * across)} ${n(y + sin * along + cos * across)}`;
	return `M${at(0, 0)}Q${at(length * 0.45, bend + width)} ${at(length, 0)}Q${at(length * 0.55, bend - width)} ${at(0, 0)}Z`;
}

function chip(x: number, y: number, size: number, degrees: number) {
	const corner = (turn: number, reach: number) => {
		const angle = ((degrees + turn) * Math.PI) / 180;
		return `${n(x + Math.cos(angle) * size * reach)} ${n(y + Math.sin(angle) * size * reach)}`;
	};
	return `M${corner(0, 1)}L${corner(80, 0.7)}L${corner(170, 1.1)}L${corner(265, 0.65)}Z`;
}

const join = <T>(items: readonly T[], draw: (item: T, index: number) => string) =>
	items.map(draw).join('');

/** Uneven but repeatable offset for mark i. */
const jitter = (i: number) => Math.sin(i * 12.9898) * 0.5;

const TEXTURES: Record<FaceColorId, Texture> = {
	// Etched shade gathering under the chin, one dry highlight at the crown.
	orb: {
		dark: join([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], (i) =>
			hair(5 + i * 2.1, 28.6 + jitter(i), 6.4 + jitter(i + 3) * 3, -58, 0.5, 0.42)
		),
		light:
			hair(6.6, 11.6, 9.5, -42, -1.6, 0.75) +
			hair(8.6, 11.4, 5.6, -40, -0.9, 0.5) +
			hair(17.4, 5.4, 4, 14, -0.4, 0.4)
	},
	// The app icon: an upright brush, loaded at the crown and dry by the chin.
	cobalt: {
		dark: join([0, 1, 2, 3, 4], (i) =>
			hair(
				9.6 + i * 3.2,
				4 + Math.abs(i - 2) * 0.8,
				6 + jitter(i) * 2,
				90,
				jitter(i + 2),
				0.5
			)
		),
		light: join([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], (i) =>
			hair(
				4.6 + i * 1.9,
				29,
				5.4 + Math.abs(i - 6) * 1.1 + jitter(i) * 3,
				-90,
				jitter(i + 5) * 0.6,
				0.4 + (i % 3) * 0.16
			)
		)
	},
	// Chalk dust.
	slate: {
		dark: join([0, 1, 2, 3, 4, 5], (i) => chip(7 + i * 3.6, 26 + jitter(i) * 2, 0.7, i * 47)),
		light: join([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13], (i) =>
			chip(
				16 + Math.cos(i * 2.4) * (7.6 + (i % 4) * 1.1),
				16 + Math.sin(i * 2.4) * (7.8 + (i % 3) * 1.2),
				0.36 + (i % 3) * 0.14,
				i * 61
			)
		)
	},
	// Low tide.
	ocean: {
		dark: join([0, 1, 2, 3], (i) =>
			[0, 1, 2]
				.map((k) => hair(3 + k * 8.4 + i * 1.3, 21.6 + i * 2, 8, 0, k % 2 ? 1 : -1, 0.36))
				.join('')
		),
		light: hair(8, 8.6, 9, -14, -1.2, 0.5) + hair(7, 11, 4.5, -18, -0.5, 0.36)
	},
	// Tree rings from an off-centre heart.
	iris: {
		dark: join([0, 1, 2, 3], (i) =>
			hair(29 - i * 2.4, 11 + i * 1.3, 17 - i * 2.4, 116, -4.6, 0.36)
		),
		light: join([0, 1, 2], (i) => hair(4.4 + i * 2, 14 - i * 0.7, 9.6 - i * 2, -54, -1.8, 0.4))
	},
	// Seeds.
	berry: {
		dark: join([0, 1, 2, 3, 4, 5, 6, 7], (i) =>
			hair(
				6 + (i % 4) * 5.8 + (i > 3 ? 2.4 : 0),
				i > 3 ? 26 : 22.6,
				1.9,
				70 + jitter(i) * 50,
				0.3,
				0.6
			)
		),
		light: join([0, 1, 2, 3, 4], (i) =>
			hair(
				8 + i * 3.9,
				8.6 - Math.sin((i / 4) * Math.PI) * 2.4,
				1.7,
				70 + jitter(i) * 50,
				0.3,
				0.55
			)
		)
	},
	// Wood grain.
	amber: {
		dark: join([0, 1, 2, 3, 4], (i) =>
			hair(3.4, 20.8 + i * 1.8, 25, jitter(i) * 5, 1.5 - i * 0.6, 0.36)
		),
		light: hair(6, 9.6, 19, 2, -1.4, 0.42) + hair(8.4, 7.4, 13, -2, -1, 0.36)
	},
	// A pressed leaf.
	pine: {
		dark:
			hair(5, 28, 25, -46, 1.6, 0.4) +
			join([0, 1, 2], (i) => hair(9.4 + i * 4, 24 - i * 4, 8 - i, 8, 0.9, 0.36)),
		light: join([0, 1, 2], (i) => hair(9 + i * 4, 23.6 - i * 4.4, 7.4 - i, -100, -0.9, 0.36))
	},
	minako: { dark: '', light: '' },
	souma: { dark: '', light: '' },
	// Terrazzo.
	sand: {
		dark: join([0, 1, 2, 3, 4, 5, 6, 7, 8], (i) =>
			chip(
				16 + Math.cos(i * 0.72 + 0.2) * (9 + (i % 2) * 1.4),
				16.6 + Math.sin(i * 0.72 + 0.2) * (9 + (i % 3) * 0.8),
				0.6 + (i % 3) * 0.32,
				i * 73
			)
		),
		light: join([0, 1, 2, 3, 4], (i) => chip(6.5 + i * 4.7, 25 + jitter(i) * 4, 0.8, i * 39))
	}
};

export function faceTexture(color: FaceColorId): Texture {
	return TEXTURES[color];
}
