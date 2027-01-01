import { hashSeed, shapeById, type FaceExpressionId, type FaceShapeId } from './face-token';

/**
 * A face is one silhouette plus five ink strokes: two eyes and three marks.
 * Every expression poses those same parts, and one spring vector moves between
 * poses, so any action can be interrupted without a cut.
 */
const POINTS = 72;
const CENTER = 16;
const TAU = Math.PI * 2;
const HARMONICS = [2, 3, 5, 8] as const;

/** Centre x, y, half length, angle in degrees, bend, width. */
type Stroke = readonly [number, number, number, number, number, number];
type Strokes = readonly [Stroke, Stroke, Stroke];

type Pose = {
	/** Silhouette this action leans toward, and how far. */
	form?: FaceShapeId;
	mix?: number;
	x?: number;
	y?: number;
	rot?: number;
	sx?: number;
	sy?: number;
	/** Lobe depth for each of HARMONICS. */
	lobes?: readonly [number, number, number, number];
	bob?: number;
	sway?: number;
	squash?: number;
	/** Cycles per second. */
	tempo?: number;
	/** How strongly the marks draw and undraw themselves. */
	pulse?: number;
	/** Turns per second for the orbiting marks. */
	spin?: number;
	/** How strongly the marks follow the writing hand. */
	write?: number;
	eyes: readonly [Stroke, Stroke];
	marks?: Strokes;
};

const NO_MARKS: Strokes = [
	[24, 8, 0, -45, 0, 0],
	[25, 7, 0, -45, 0, 0],
	[26, 6, 0, -45, 0, 0]
];

const POSES: Record<FaceExpressionId, Pose> = {
	calm: {
		bob: 0.3,
		tempo: 0.4,
		eyes: [
			[-4.4, 0, 1.8, 90, 0, 4.2],
			[4.4, 0, 1.8, 90, 0, 4.2]
		]
	},
	curious: {
		rot: -2,
		bob: 0.5,
		sway: 3,
		squash: 0.025,
		tempo: 0.65,
		eyes: [
			[-4.5, 0, 2.2, 82, 0, 4.4],
			[4.4, 0.2, 1.7, 82, 0, 3.8]
		]
	},
	// A thought cloud, looking up at three rising dots.
	thinking: {
		form: 'cloud',
		mix: 0.85,
		x: -1.6,
		y: 2,
		sx: 0.92,
		sy: 0.92,
		lobes: [0.3, 0.3, 0.35, 0],
		bob: 0.5,
		sway: 2.5,
		squash: 0.02,
		tempo: 0.6,
		pulse: 0.6,
		eyes: [
			[-3.3, -1.1, 1.5, 84, 0, 3.9],
			[5, -1.5, 1.9, 84, 0, 4.2]
		],
		marks: [
			[23.4, 6.8, 0, -45, 0, 1.7],
			[26.4, 4.5, 0, -45, 0, 2.2],
			[29.4, 2.5, 0, -45, 0, 2.7]
		]
	},
	// A sheet of paper, one wavy line, and the pen nib scrubbing back and
	// forth along it.
	writing: {
		form: 'squircle',
		mix: 0.8,
		x: -1.4,
		y: -3.9,
		rot: -5,
		sx: 0.86,
		sy: 0.8,
		bob: 0.35,
		sway: 3,
		squash: 0.02,
		tempo: 1,
		write: 1,
		eyes: [
			[-3.2, 1.8, 1.1, 60, 0, 3.7],
			[4.8, 2, 1.1, 60, 0, 3.7]
		],
		marks: [
			[13.4, 27.5, 7.2, 0, 0, 1.3],
			[13.4, 27.5, 0, 0, 0, 0],
			[22.2, 25.1, 2.9, 130, 0, 2]
		]
	},
	// A nut on the move, with speed lines.
	keen: {
		form: 'hexagon',
		mix: 0.85,
		x: 1.9,
		rot: 7,
		sx: 0.93,
		sy: 0.9,
		bob: 0.5,
		sway: 5,
		squash: 0.045,
		tempo: 1.3,
		pulse: 0.6,
		eyes: [
			[-3.7, -0.3, 2, 98, 0, 4],
			[5.3, -0.3, 2, 98, 0, 4]
		],
		marks: [
			[3.2, 10.6, 1.3, 0, 0, 1.3],
			[2.6, 16, 1.7, 0, 0, 1.3],
			[3.2, 21.4, 1.3, 0, 0, 1.3]
		]
	},
	// A turning clover with three marks in orbit.
	swirl: {
		form: 'circle',
		mix: 0.9,
		sx: 0.77,
		sy: 0.77,
		lobes: [0, 1.7, 0, 0],
		bob: 0.2,
		sway: 6,
		squash: 0.03,
		tempo: 0.9,
		pulse: 0.3,
		spin: 0.5,
		eyes: [
			[-4.3, 0, 1.1, 90, 0, 3.8],
			[4.3, 0, 1.1, 90, 0, 3.8]
		],
		marks: [
			[16, 2.4, 3, 0, -0.9, 1.4],
			[27.8, 22.8, 3, 120, -0.9, 1.4],
			[4.2, 22.8, 3, 240, -0.9, 1.4]
		]
	},
	// An open blossom, sending the voice outward.
	happy: {
		form: 'circle',
		mix: 0.8,
		x: -2,
		y: 0.6,
		sx: 0.88,
		sy: 0.88,
		lobes: [0, 0, 1.05, 0],
		bob: 0.9,
		sway: 4,
		squash: 0.05,
		tempo: 1.1,
		pulse: 0.6,
		eyes: [
			[-4.5, 0.6, 2, 0, -2.9, 2.3],
			[4.5, 0.6, 2, 180, 2.9, 2.3]
		],
		marks: [
			[28, 7, 1.4, -38, 0, 1.4],
			[29.8, 13.2, 1.4, -8, 0, 1.4],
			[29.4, 19.6, 1.4, 20, 0, 1.4]
		]
	},
	// Leaning into one small asterisk.
	wink: {
		x: -1.7,
		y: 1.6,
		rot: -9,
		sx: 0.92,
		sy: 0.92,
		lobes: [0.3, 0, 0.4, 0],
		bob: 0.6,
		sway: 4,
		squash: 0.03,
		tempo: 0.8,
		pulse: 0.3,
		eyes: [
			[-4.5, 0.5, 2, 0, -2.6, 2.3],
			[4.4, 0, 1.9, 90, 0, 4.2]
		],
		marks: [
			[27, 5, 2.6, 90, 0, 1.3],
			[27, 5, 2.6, 30, 0, 1.3],
			[27, 5, 2.6, -30, 0, 1.3]
		]
	},
	// A startled seal.
	wow: {
		form: 'circle',
		mix: 0.85,
		y: 2.3,
		sx: 0.84,
		sy: 0.88,
		lobes: [0, 0, 0, 1],
		bob: 0.35,
		sway: 4,
		squash: 0.05,
		tempo: 1.7,
		pulse: 0.35,
		eyes: [
			[-4.6, -0.3, 0, 90, 0, 6],
			[4.6, -0.1, 0, 90, 0, 5.3]
		],
		marks: [
			[7.4, 4.4, 1.3, -122, 0, 1.4],
			[16, 2.2, 1.3, -90, 0, 1.4],
			[24.6, 4.4, 1.3, -58, 0, 1.4]
		]
	},
	wide: {
		lobes: [0.3, 0, 0, 0],
		bob: 0.3,
		tempo: 0.6,
		eyes: [
			[-4.6, 0, 0.2, 90, 0, 5.4],
			[4.6, 0, 0.2, 90, 0, 5.4]
		]
	},
	listen: {
		form: 'pebble',
		mix: 0.55,
		rot: 6,
		x: 1.2,
		sx: 0.94,
		sy: 0.96,
		bob: 0.25,
		sway: 1.4,
		tempo: 0.45,
		eyes: [
			[-5.2, 0.2, 1.6, 70, 0, 3.8],
			[3.4, 0.6, 1.3, 108, 0, 3.2]
		],
		marks: [
			[25.2, 9.4, 1.2, -30, 0.6, 1.2],
			[27.4, 12.6, 1.5, 8, -0.4, 1.2],
			[26.2, 16.4, 1.1, 36, 0.5, 1.2]
		]
	},
	link: {
		x: -1.5,
		form: 'squircle',
		mix: 0.7,
		rot: -4,
		sx: 0.9,
		sy: 0.92,
		bob: 0.4,
		sway: 3,
		tempo: 0.9,
		eyes: [
			[-4.2, -0.4, 1.5, 78, 0, 3.6],
			[4.6, 0.5, 1.5, 102, 0, 3.6]
		]
	},
	focus: {
		rot: 2,
		sy: 0.96,
		bob: 0.3,
		sway: 2,
		tempo: 0.8,
		eyes: [
			[-4.4, 0.4, 1.7, 6, 0, 2.6],
			[4.4, 0.4, 1.7, 174, 0, 2.6]
		]
	},
	// A stone that settled, breathing out.
	doze: {
		form: 'pebble',
		mix: 0.85,
		x: -1,
		y: 3.2,
		rot: 3,
		sx: 0.96,
		sy: 0.84,
		lobes: [0.3, 0, 0, 0],
		bob: 0.4,
		sway: 1.2,
		squash: 0.05,
		tempo: 0.3,
		pulse: 0.55,
		eyes: [
			[-4.6, 0.8, 1.9, 0, 1.7, 1.9],
			[4.6, 0.8, 1.9, 180, -1.7, 1.9]
		],
		marks: [
			[22.8, 7.2, 0.8, -12, -0.7, 1.1],
			[25.6, 4.8, 1.1, -12, -0.9, 1.2],
			[28.6, 2.4, 1.4, -12, -1.1, 1.3]
		]
	}
};

// Slots after the silhouette points in the spring vector.
const X = POINTS * 2;
const Y = X + 1;
const ROT = X + 2;
const SX = X + 3;
const SY = X + 4;
const LOBES = X + 5;
const BOB = LOBES + HARMONICS.length;
const SWAY = BOB + 1;
const SQUASH = BOB + 2;
const TEMPO = BOB + 3;
const PULSE = BOB + 4;
const SPIN = BOB + 5;
const LEVEL = BOB + 6;
const WRITE = BOB + 7;
export const STROKES = BOB + 8;
export const STROKE_SIZE = 6;
const SIZE = STROKES + STROKE_SIZE * 5;

const outlines = new Map<FaceShapeId, Float64Array>();

/** Evenly spaced points around a shape path, clockwise from the top. */
export function sampleOutline(id: FaceShapeId): Float64Array {
	const cached = outlines.get(id);
	if (cached) return cached;
	const tokens = shapeById(id)!.path.match(/[MCLHVZ]|-?[\d.]+/g)!;
	const dense: [number, number][] = [];
	let at = 0;
	let command = '';
	let px = 0;
	let py = 0;
	const read = () => Number(tokens[at++]);
	const lineTo = (x: number, y: number) => {
		for (let i = 1; i <= 24; i += 1) {
			dense.push([px + ((x - px) * i) / 24, py + ((y - py) * i) / 24]);
		}
		px = x;
		py = y;
	};
	while (at < tokens.length) {
		if (/[A-Z]/.test(tokens[at]!)) command = tokens[at++]!;
		if (command === 'Z') break;
		if (command === 'M') {
			px = read();
			py = read();
			dense.push([px, py]);
		} else if (command === 'L') lineTo(read(), read());
		else if (command === 'H') lineTo(read(), py);
		else if (command === 'V') lineTo(px, read());
		else {
			const [ax, ay, bx, by, x, y] = [read(), read(), read(), read(), read(), read()];
			for (let i = 1; i <= 24; i += 1) {
				const t = i / 24;
				const u = 1 - t;
				dense.push([
					u * u * u * px + 3 * u * u * t * ax + 3 * u * t * t * bx + t * t * t * x,
					u * u * u * py + 3 * u * u * t * ay + 3 * u * t * t * by + t * t * t * y
				]);
			}
			px = x;
			py = y;
		}
	}
	const [startX, startY] = dense[0]!;
	if (Math.hypot(px - startX, py - startY) > 0.01) lineTo(startX, startY);

	// Every outline has to start at the same angle, or a morph twists.
	let top = 0;
	dense.forEach(([x, y], i) => {
		if (y < CENTER && Math.abs(x - CENTER) < Math.abs(dense[top]![0] - CENTER) - 0.01) top = i;
		else if (dense[top]![1] >= CENTER && y < CENTER) top = i;
	});
	const loop = [...dense.slice(top), ...dense.slice(1, top + 1)];
	const lengths = [0];
	for (let i = 1; i < loop.length; i += 1) {
		lengths.push(
			lengths[i - 1]! +
				Math.hypot(loop[i]![0] - loop[i - 1]![0], loop[i]![1] - loop[i - 1]![1])
		);
	}
	const total = lengths.at(-1)!;
	const points = new Float64Array(POINTS * 2);
	let j = 1;
	for (let i = 0; i < POINTS; i += 1) {
		const want = (total * i) / POINTS;
		while (j < lengths.length - 1 && lengths[j]! < want) j += 1;
		const span = lengths[j]! - lengths[j - 1]! || 1;
		const t = (want - lengths[j - 1]!) / span;
		points[i * 2] = loop[j - 1]![0] + (loop[j]![0] - loop[j - 1]![0]) * t;
		points[i * 2 + 1] = loop[j - 1]![1] + (loop[j]![1] - loop[j - 1]![1]) * t;
	}
	outlines.set(id, points);
	return points;
}

/** The spring vector a face comes to rest on. */
export function faceTarget(
	shapeId: FaceShapeId,
	expression: FaceExpressionId,
	active: boolean
): Float64Array {
	const pose = POSES[expression];
	const own = sampleOutline(shapeId);
	const form = sampleOutline(pose.form ?? shapeId);
	const borrow = pose.form ? (pose.mix ?? 0) : 0;
	// Preserve the curls and part through action morphs.
	const mix = shapeId === 'minako' || shapeId === 'souma' ? borrow * 0.22 : borrow;
	const v = new Float64Array(SIZE);
	for (let i = 0; i < own.length; i += 1) v[i] = own[i]! + (form[i]! - own[i]!) * mix;
	v[X] = pose.x ?? 0;
	v[Y] = pose.y ?? 0;
	v[ROT] = pose.rot ?? 0;
	v[SX] = pose.sx ?? 1;
	v[SY] = pose.sy ?? 1;
	v.set(pose.lobes ?? [0, 0, 0, 0], LOBES);
	v[BOB] = pose.bob ?? 0;
	v[SWAY] = pose.sway ?? 0;
	v[SQUASH] = pose.squash ?? 0;
	v[TEMPO] = pose.tempo ?? 0.5;
	v[PULSE] = pose.pulse ?? 0;
	v[SPIN] = active ? (pose.spin ?? 0) : 0;
	v[LEVEL] = active ? 1 : 0;
	v[WRITE] = pose.write ?? 0;
	const strokes = [...pose.eyes, ...(pose.marks ?? NO_MARKS)];
	strokes.forEach((stroke, i) => v.set(stroke, STROKES + i * STROKE_SIZE));
	// Eyes are drawn from the persona's own anchor, so follow the borrowed form.
	const anchor = shapeById(shapeId)!;
	const formAnchor = shapeById(pose.form ?? shapeId)!;
	const shift = ((formAnchor.eyeY - anchor.eyeY) * mix) / anchor.eyeScale;
	v[STROKES + 1]! += shift;
	v[STROKES + STROKE_SIZE + 1]! += shift;
	return v;
}

export type FaceStroke = { d: string; width: number; filled?: boolean };
export type FaceFrame = {
	body: string;
	ink: string;
	transform: string;
	/** Degrees the orbiting marks have turned. */
	turn: number;
	eyes: FaceStroke[];
	marks: FaceStroke[];
};

export type FaceClock = { phase: number; turn: number };

const n = (value: number) => Math.round(value * 100) / 100;

/** Closed curve through the midpoints, so corners land soft like cut paper. */
function closedCurve(xy: Float64Array): string {
	const count = xy.length / 2;
	const mid = (i: number) => {
		const a = (i % count) * 2;
		const b = ((i + 1) % count) * 2;
		return `${n((xy[a]! + xy[b]!) / 2)} ${n((xy[a + 1]! + xy[b + 1]!) / 2)}`;
	};
	let d = `M${mid(count - 1)}`;
	for (let i = 0; i < count; i += 1) d += `Q${n(xy[i * 2]!)} ${n(xy[i * 2 + 1]!)} ${mid(i)}`;
	return `${d}Z`;
}

type StrokeValues = [number, number, number, number, number, number];

function readStroke(v: Float64Array, index: number): StrokeValues {
	const o = STROKES + index * STROKE_SIZE;
	return [v[o]!, v[o + 1]!, v[o + 2]!, v[o + 3]!, v[o + 4]!, v[o + 5]!];
}

function scaleStroke(stroke: Stroke, amount: number): StrokeValues {
	return [
		stroke[0],
		stroke[1],
		stroke[2] * amount,
		stroke[3],
		stroke[4] * amount,
		stroke[5] * (0.6 + 0.4 * amount)
	];
}

function mixStroke(a: Stroke, b: Stroke, t: number): StrokeValues {
	if (t <= 0) return [a[0], a[1], a[2], a[3], a[4], a[5]];
	if (t >= 1) return [b[0], b[1], b[2], b[3], b[4], b[5]];
	return [
		a[0] + (b[0] - a[0]) * t,
		a[1] + (b[1] - a[1]) * t,
		a[2] + (b[2] - a[2]) * t,
		a[3] + (b[3] - a[3]) * t,
		a[4] + (b[4] - a[4]) * t,
		a[5] + (b[5] - a[5]) * t
	];
}

function drawStroke(stroke: Stroke, penSlot: boolean): FaceStroke {
	const angle = (stroke[3] * Math.PI) / 180;
	const px = Math.cos(angle);
	const py = Math.sin(angle);
	const half = Math.max(0.01, stroke[2]);
	const dx = px * half;
	const dy = py * half;
	const bend = stroke[4];
	const x = stroke[0];
	const y = stroke[1];
	const width = Math.max(0, n(stroke[5]));
	if (penSlot && half > 1.2 && width > 1.4) {
		const nx = -py;
		const ny = px;
		const barrel = Math.max(0.45, width * 0.33);
		const nib = Math.min(1.45, half * 0.48);
		const nibHalf = barrel * 0.58;
		const baseX = x + px * (half - nib);
		const baseY = y + py * (half - nib);
		const tipX = x + dx;
		const tipY = y + dy;
		const tailX = x - dx;
		const tailY = y - dy;
		const round = Math.min(0.5, half * 0.2);
		const d =
			`M${n(tailX + nx * barrel)} ${n(tailY + ny * barrel)}` +
			`L${n(baseX + nx * barrel)} ${n(baseY + ny * barrel)}` +
			`L${n(baseX + nx * nibHalf)} ${n(baseY + ny * nibHalf)}` +
			`L${n(tipX)} ${n(tipY)}` +
			`L${n(baseX - nx * nibHalf)} ${n(baseY - ny * nibHalf)}` +
			`L${n(baseX - nx * barrel)} ${n(baseY - ny * barrel)}` +
			`L${n(tailX - nx * barrel)} ${n(tailY - ny * barrel)}` +
			`Q${n(tailX - px * round)} ${n(tailY - py * round)} ${n(tailX + nx * barrel)} ${n(tailY + ny * barrel)}Z`;
		return { d, width: 0, filled: true };
	}
	return {
		d: `M${n(x - dx)} ${n(y - dy)}Q${n(x - Math.sin(angle) * bend)} ${n(y + Math.cos(angle) * bend)} ${n(x + dx)} ${n(y + dy)}`,
		width
	};
}

function strokeAt(v: Float64Array, index: number, amount: number): FaceStroke {
	return drawStroke(scaleStroke(readStroke(v, index), amount), index === 4);
}

const WRITE_X0 = 6.2;
const WRITE_X1 = 20.6;
const WRITE_Y = 27.5;
const WRITE_AMPLITUDE = 0.72;
const WRITE_WAVES = 2.5;
const WRITE_LINE_SAMPLES = 48;

/** A point along the single back-and-forth writing curve. */
function wavePoint(t: number): [number, number] {
	const u = Math.max(0, Math.min(1, t));
	return [
		WRITE_X0 + (WRITE_X1 - WRITE_X0) * u,
		WRITE_Y + Math.sin(u * TAU * WRITE_WAVES) * WRITE_AMPLITUDE
	];
}

/** A point along a stroke's quadratic curve, from its start to its end. */
function strokePoint(stroke: Stroke, t: number): [number, number] {
	const angle = (stroke[3] * Math.PI) / 180;
	const ux = Math.cos(angle);
	const uy = Math.sin(angle);
	const nx = -uy;
	const ny = ux;
	return [
		stroke[0] + (2 * t - 1) * stroke[2] * ux + 2 * t * (1 - t) * stroke[4] * nx,
		stroke[1] + (2 * t - 1) * stroke[2] * uy + 2 * t * (1 - t) * stroke[4] * ny
	];
}

function writingPen(pen: Stroke, t: number): StrokeValues {
	const nib = wavePoint(t);
	const dx = WRITE_X1 - WRITE_X0;
	const slope =
		(Math.cos(Math.max(0, Math.min(1, t)) * TAU * WRITE_WAVES) *
			WRITE_AMPLITUDE *
			TAU *
			WRITE_WAVES) /
		dx;
	const tilt = ((Math.atan(slope) * 180) / Math.PI) * 0.16;
	const penAngle = pen[3] + tilt;
	const angle = (penAngle * Math.PI) / 180;
	const half = Math.max(0.01, pen[2]);
	return [
		nib[0] - Math.cos(angle) * half,
		nib[1] - Math.sin(angle) * half,
		half,
		penAngle,
		0,
		pen[5]
	];
}

function drawWritingLine(normal: Stroke, lineWidth: number, weight: number): FaceStroke {
	const width = Math.max(0, n(normal[5] * (1 - weight) + lineWidth * weight));
	if (width <= 0) return { d: '', width: 0 };
	let d = '';
	for (let i = 0; i < WRITE_LINE_SAMPLES; i += 1) {
		const u = i / (WRITE_LINE_SAMPLES - 1);
		const wave = wavePoint(u);
		const curve = strokePoint(normal, u);
		const x = curve[0] * (1 - weight) + wave[0] * weight;
		const y = curve[1] * (1 - weight) + wave[1] * weight;
		d += `${i === 0 ? 'M' : 'L'}${n(x)} ${n(y)}`;
	}
	return { d, width };
}

export function faceFrame(v: Float64Array, clock: FaceClock, seed: string): FaceFrame {
	const hand = (hashSeed(`${seed}:hand`) % 628) / 100;
	const level = v[LEVEL]!;
	const beat = clock.phase * TAU;
	const drift = beat * 0.35;
	const fill = new Float64Array(POINTS * 2);
	const outer = new Float64Array(POINTS * 2);
	const inner = new Float64Array(POINTS * 2);
	for (let i = 0; i < POINTS; i += 1) {
		const px = v[i * 2]! - CENTER;
		const py = v[i * 2 + 1]! - CENTER;
		const angle = Math.atan2(py, px);
		let push = 0.16 * Math.sin(3 * angle + hand) + 0.1 * Math.sin(7 * angle - hand * 2);
		HARMONICS.forEach((k, h) => {
			push += v[LOBES + h]! * Math.cos(k * (angle + Math.PI / 2) - drift * (h % 2 ? 1 : -1));
		});
		const cos = Math.cos(angle);
		const sin = Math.sin(angle);
		fill[i * 2] = CENTER + px + cos * push;
		fill[i * 2 + 1] = CENTER + py + sin * push;
		// The pen line is printed a little off the fill, and its pressure varies.
		const slip = push + 0.14 * Math.sin(4 * angle + hand * 3 + drift);
		const pressure = Math.max(0, 0.42 + 0.42 * Math.sin(angle * 2 + hand + 0.8));
		const ix = CENTER + 0.55 + px + cos * slip;
		const iy = CENTER - 0.5 + py + sin * slip;
		inner[i * 2] = ix;
		inner[i * 2 + 1] = iy;
		outer[i * 2] = ix + cos * pressure;
		outer[i * 2 + 1] = iy + sin * pressure;
	}

	const breath = Math.sin(beat) * level;
	const squash = v[SQUASH]! * breath;
	const x = v[X]!;
	const y = v[Y]! - v[BOB]! * breath;
	const rot = v[ROT]! + v[SWAY]! * Math.sin(beat / 2) * level;
	const drawn = (i: number) =>
		1 - v[PULSE]! * level * (0.5 + 0.5 * Math.sin(beat - i * 1.15 + Math.PI));
	const write = Math.max(0, Math.min(1, v[WRITE]!));
	const nibT = 0.5 + 0.5 * Math.cos(beat);
	const marks = [2, 3, 4].map((slot, i) => {
		const raw = readStroke(v, slot);
		const normal = scaleStroke(raw, drawn(i));
		if (write <= 0) return drawStroke(normal, slot === 4);
		if (i === 0) return drawWritingLine(normal, raw[5], write);
		if (i === 2) {
			const pen = writingPen(raw, nibT);
			return drawStroke(mixStroke(normal, pen, write), true);
		}
		return drawStroke(normal, false);
	});

	return {
		body: closedCurve(fill),
		ink: closedCurve(outer) + closedCurve(inner),
		transform: `translate(${n(CENTER + x)} ${n(CENTER + y)}) rotate(${n(rot)}) scale(${n(v[SX]! - squash)} ${n(v[SY]! + squash)}) translate(-16 -16)`,
		turn: n(clock.turn * 360),
		eyes: [strokeAt(v, 0, 1), strokeAt(v, 1, 1)],
		marks
	};
}

export type FaceMotion = ReturnType<typeof createFaceMotion>;

type ParkedFace = {
	value: Float64Array;
	speed: Float64Array;
	clock: FaceClock;
	turnSpeed: number;
	target: Float64Array;
	at: number;
};

// A space or session switch unmounts the face while the run is still going.
// The next mount of the same seed has to continue that spring, not replay it.
const parkedFaces = new Map<string, ParkedFace>();

/** The pose a face left behind, so the next mount can paint it before the first frame. */
export function parkedFace(seed: string): ParkedFace | undefined {
	const parked = parkedFaces.get(seed);
	if (!parked) return undefined;
	return {
		value: Float64Array.from(parked.value),
		speed: Float64Array.from(parked.speed),
		clock: { phase: parked.clock.phase, turn: parked.clock.turn },
		turnSpeed: parked.turnSpeed,
		target: parked.target,
		at: parked.at
	};
}

export function createFaceMotion(start: Float64Array, seed = '') {
	const parked = seed ? parkedFaces.get(seed) : undefined;
	const value = Float64Array.from(parked?.value ?? start);
	const speed = Float64Array.from(parked?.speed ?? new Float64Array(SIZE));
	const clock: FaceClock = parked
		? { phase: parked.clock.phase, turn: parked.clock.turn }
		: { phase: 0, turn: 0 };
	let turnSpeed = parked?.turnSpeed ?? 0;
	let target = parked?.target ?? start;

	/** Advances the springs. Returns false once the face is still. */
	function step(seconds: number): boolean {
		const total = Math.min(seconds, 0.064);
		const steps = Math.max(1, Math.ceil(total / 0.008));
		const dt = total / steps;
		let moving = 0;
		for (let s = 0; s < steps; s += 1) {
			moving = 0;
			// A finished reply lets the borrowed silhouette go slowly. The eyes
			// and marks come home first, so the face settles instead of snapping.
			const releasing = target[LEVEL]! < value[LEVEL]!;
			for (let i = 0; i < SIZE; i += 1) {
				// The silhouette arrives as a wave: the crown leads, the base trails.
				const returning = i < X ? releasing : false;
				const stiffness = returning
					? 14
					: i < X
						? 150 + 55 * Math.cos((Math.floor(i / 2) / POINTS) * TAU)
						: i < LOBES
							? 130
							: 165;
				const damping = returning
					? 9
					: i >= BOB && i < STROKES
						? 26
						: i < LOBES
							? 14.5
							: 18;
				const gap = target[i]! - value[i]!;
				speed[i]! += (gap * stiffness - speed[i]! * damping) * dt;
				value[i]! += speed[i]! * dt;
				moving = Math.max(moving, Math.abs(gap), Math.abs(speed[i]!) * 0.1);
			}
			clock.phase += value[TEMPO]! * value[LEVEL]! * dt;
			if (target[SPIN]! > 0) {
				turnSpeed = value[SPIN]!;
			} else {
				// Unwind to the nearest whole turn, so the marks land where they are drawn.
				const gap = Math.round(clock.turn) - clock.turn;
				turnSpeed += (gap * 90 - turnSpeed * 17) * dt;
				moving = Math.max(moving, Math.abs(gap) * 10, Math.abs(turnSpeed));
			}
			clock.turn += turnSpeed * dt;
		}
		return moving > 0.01 || target[LEVEL]! > 0;
	}

	if (parked?.at) {
		// The face was off screen. Catch the spring up instead of freezing it.
		const away = (Date.now() - parked.at) / 1000;
		if (away > 0.05) step(Math.min(away, 2));
	}

	return {
		value,
		clock,
		step,
		retarget(next: Float64Array) {
			target = next;
		},
		/** A small physical push: it squashes, then springs back. */
		nudge(amount: number) {
			speed[SY]! -= amount;
			speed[SX]! += amount * 0.7;
			speed[ROT]! += amount * 22;
		},
		/** Remember this pose so the next mount of the same seed can continue. */
		park() {
			if (!seed) return;
			parkedFaces.set(seed, {
				value: Float64Array.from(value),
				speed: Float64Array.from(speed),
				clock: { phase: clock.phase, turn: clock.turn },
				turnSpeed,
				target,
				at: Date.now()
			});
		}
	};
}
