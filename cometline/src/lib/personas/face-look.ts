import type { FaceColorId, FaceExpressionId } from './face-token';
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
	outline: string;
	sclera: string;
	mouth: string;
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
		skin: '#f3c4a4',
		hair: '#f0d27a',
		hairShade: '#ddb85c',
		hairLight: '#f8e6a8',
		blush: '#f0a09a',
		iris: '#3f86de',
		pupil: '#2d5eae',
		lid: '#6a93c8',
		outline: '#7aa4d4',
		sclera: '#fffaf4',
		mouth: '#d48480',
		cream: '#f7f1e6',
		blue: '#2d5fbe',
		blueDeep: '#234c9a',
		gold: '#d4aa4e',
		goldDeep: '#b88932'
	},
	souma: {
		id: 'souma',
		sky: '#c5e2f6',
		skin: '#f2c09e',
		hair: '#f3d88c',
		hairShade: '#e0c06a',
		hairLight: '#f8e8b4',
		blush: '#ee9c96',
		iris: '#3f86de',
		pupil: '#2d5eae',
		lid: '#6a93c8',
		outline: '#7aa4d4',
		sclera: '#fffaf4',
		mouth: '#d48480',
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

export type LookMouth =
	| { kind: 'smile'; d: string }
	| { kind: 'o'; cx: number; cy: number; r: number }
	| { kind: 'line'; d: string };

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
	if (closed) return { kind: 'lid', d: stroke.d, width: Math.max(1.45, stroke.width * 0.68) };
	const span = Math.max(length, stroke.width);
	const rx = Math.max(2.28, span * 0.58);
	const ry = Math.max(2.48, span * 0.62);
	return { kind: 'open', cx, cy, rx, ry };
}

/** Small friendly mouth that follows the shared expression, without Orb's action marks. */
export function lookMouth(expression: FaceExpressionId): LookMouth {
	if (expression === 'wow' || expression === 'wink' || expression === 'wide') {
		return { kind: 'o', cx: 0, cy: 6.15, r: expression === 'wow' ? 1.15 : 0.95 };
	}
	if (expression === 'doze') return { kind: 'line', d: 'M-1.45 5.85Q0 6.05 1.45 5.85' };
	if (expression === 'happy') return { kind: 'smile', d: 'M-1.85 5.85Q0 7.55 1.85 5.85' };
	return { kind: 'smile', d: 'M-1.55 6.05Q0 7.15 1.55 6.05' };
}
