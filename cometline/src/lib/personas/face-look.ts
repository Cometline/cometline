import type { FaceColorId } from './face-token';
import type { FaceStroke } from './face-motion';

export type FaceLookId = 'minako' | 'souma';

export type FaceLook = {
	id: FaceLookId;
	sky: string;
	skin: string;
	hair: string;
	hairShade: string;
	hairLight: string;
	blush: string;
	iris: string;
	pupil: string;
	lid: string;
	sclera: string;
	cream: string;
	blue: string;
	blueDeep: string;
	gold: string;
	goldDeep: string;
};

const LOOKS: Record<FaceLookId, FaceLook> = {
	minako: {
		id: 'minako',
		sky: '#c5e2f6',
		skin: '#f6e3cc',
		hair: '#f0d58a',
		hairShade: '#e0be68',
		hairLight: '#f8e8b4',
		blush: '#f0b2aa',
		iris: '#3d78d4',
		pupil: '#2a4f96',
		lid: '#5a7eb8',
		sclera: '#fffaf3',
		cream: '#f7f1e6',
		blue: '#2d5fbe',
		blueDeep: '#234c9a',
		gold: '#d4aa4e',
		goldDeep: '#b88932'
	},
	souma: {
		id: 'souma',
		sky: '#c5e2f6',
		skin: '#f6e3cc',
		hair: '#f2dca0',
		hairShade: '#e2c67a',
		hairLight: '#f8ebc0',
		blush: '#f0b2aa',
		iris: '#3d78d4',
		pupil: '#2a4f96',
		lid: '#5a7eb8',
		sclera: '#fffaf3',
		cream: '#f7f1e6',
		blue: '#2d5fbe',
		blueDeep: '#234c9a',
		gold: '#d4aa4e',
		goldDeep: '#b88932'
	}
};

export function isFaceLookId(value: string | undefined): value is FaceLookId {
	return value === 'minako' || value === 'souma';
}

export function faceLook(color?: FaceColorId | string): FaceLook | undefined {
	return isFaceLookId(color) ? LOOKS[color] : undefined;
}

export type LookEye =
	| { kind: 'open'; cx: number; cy: number; rx: number; ry: number }
	| { kind: 'lid'; d: string; width: number };

const EYE_PATH = /^M(-?[\d.]+) (-?[\d.]+)Q(-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+)$/;

/** Turn the shared stroke pose into a filled eye, or keep a closed lid curve. */
export function lookEye(stroke: FaceStroke): LookEye {
	const match = EYE_PATH.exec(stroke.d);
	if (!match) return { kind: 'lid', d: stroke.d, width: stroke.width };
	const x1 = Number(match[1]);
	const y1 = Number(match[2]);
	const qx = Number(match[3]);
	const qy = Number(match[4]);
	const x2 = Number(match[5]);
	const y2 = Number(match[6]);
	const cx = (x1 + x2) / 2;
	const cy = (y1 + y2) / 2;
	const dx = x2 - x1;
	const dy = y2 - y1;
	const length = Math.hypot(dx, dy);
	const bend = Math.hypot(qx - cx, qy - cy);
	const closed =
		bend > 0.85 || (length > 1.1 && Math.abs(dx) > Math.abs(dy) * 1.15) || stroke.width < 2.1;
	if (closed) return { kind: 'lid', d: stroke.d, width: Math.max(1.5, stroke.width * 0.72) };
	const rx = Math.max(1.7, stroke.width * 0.58);
	const ry = Math.max(2.35, length * 0.52 + stroke.width * 0.46);
	return { kind: 'open', cx, cy, rx, ry };
}
