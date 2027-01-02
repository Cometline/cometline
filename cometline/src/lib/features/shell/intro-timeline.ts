import { DEFAULT_FACE_EXPRESSION } from '#lib/personas/face-action.js';
import { faceColor, resolveAvatarToken, type FaceExpressionId } from '#lib/personas/face-token.js';

export const INTRO_BEATS = {
	launch: 80, // the comet enters from the left
	land: 900, // the comet head settles as the lead persona
	wake: 1050, // the lead opens its eyes
	gather: 1750, // the line spreads and sparks leave for the companions
	handoff: 3000, // the lead messages the right companion
	reply: 3900, // the reply comes back
	title: 4500, // the cast lifts and the wordmark resolves
	still: 6000, // the finished title card, used for reduced motion
	total: 6300 // begin the exit
};

export const INTRO_EXIT_MS = 800;
export const INTRO_STILL_MS = 1800;

/** Opacity of the backdrop once the lead has landed. */
export const INTRO_BACKDROP_REST = 0.38;
const INTRO_BACKDROP_OPEN = 0.95;

export type IntroRole = 'left' | 'right' | 'lead';
export type Point = readonly [number, number];

export const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
export const clamp01 = (t: number) => Math.max(0, Math.min(1, t));
export const seg = (now: number, start: number, end: number) =>
	clamp01((now - start) / (end - start));
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const overshoot = (t: number) =>
	t <= 0 ? 0 : 1 + 2.9 * Math.pow(t - 1, 3) + 1.9 * Math.pow(t - 1, 2);

export type IntroCastMember = { id: string; role: IntroRole; installed: boolean };

/**
 * The persona in front leads. Up to two installed personas stand beside it,
 * and shipped guests fill any open side. A lone companion takes the right,
 * where the handoff goes.
 */
export function introCast(
	leadId: string,
	installedIds: readonly string[],
	guestIds: readonly string[]
): IntroCastMember[] {
	const taken = new Set([leadId]);
	const side: { id: string; installed: boolean }[] = [];
	const add = (ids: readonly string[], installed: boolean) => {
		for (const id of ids) {
			if (side.length === 2) return;
			if (taken.has(id)) continue;
			taken.add(id);
			side.push({ id, installed });
		}
	};
	add(installedIds, true);
	add(guestIds, false);
	const [first, second] = side;
	const cast: IntroCastMember[] = [];
	if (first && second) {
		const swap = first.installed && !second.installed;
		cast.push({ ...(swap ? second : first), role: 'left' });
		cast.push({ ...(swap ? first : second), role: 'right' });
	} else if (first) cast.push({ ...first, role: 'right' });
	cast.push({ id: leadId, role: 'lead', installed: true });
	return cast;
}

/** The lead's face color, unless it is too pale to read as text. */
export function introAccent(avatarToken: string, seed: string): string {
	const spec = resolveAvatarToken(avatarToken, seed);
	const color = spec.kind === 'face' ? faceColor(spec.color) : faceColor('cobalt');
	return (color.id === 'sand' ? faceColor('cobalt') : color).fill;
}

type Role = {
	x: number;
	y: number;
	size: number;
	born: number;
	expressions: readonly (readonly [number, FaceExpressionId])[];
	/** Time and sideways look, in face units. */
	looks: readonly (readonly [number, number])[];
	nudges: readonly (readonly [number, number])[];
	blinks: readonly number[];
};

const T = INTRO_BEATS;
const rest = DEFAULT_FACE_EXPRESSION;

const ROLES: Record<IntroRole, Role> = {
	left: {
		x: -218,
		y: 14,
		size: 132,
		born: 2150,
		expressions: [
			[0, 'wide'],
			[2450, 'happy'],
			[3050, 'writing'],
			[4300, 'happy'],
			[5000, rest]
		],
		looks: [
			[0, 1.4],
			[2400, 0.8],
			[3000, 0],
			[5000, 0.6]
		],
		nudges: [[2150, 0.6]],
		blinks: [5900]
	},
	right: {
		x: 218,
		y: 14,
		size: 132,
		born: 2300,
		expressions: [
			[0, 'wide'],
			[2600, 'focus'],
			[3400, 'keen'],
			[3900, 'wink'],
			[4700, rest]
		],
		looks: [
			[0, -1.4],
			[2600, -0.8],
			[3400, 0],
			[4700, -0.6]
		],
		nudges: [
			[2300, 0.6],
			[3400, 0.5]
		],
		blinks: [5300]
	},
	lead: {
		x: 0,
		y: 0,
		size: 184,
		born: T.land,
		expressions: [
			[0, rest],
			[4300, 'happy'],
			[5100, rest]
		],
		looks: [
			[0, 0],
			[1200, -2.2],
			[1500, 2.2],
			[1750, -2],
			[1950, 2],
			[3500, -2],
			[3850, 2],
			[4300, 0]
		],
		nudges: [
			[T.land, 1],
			[T.gather, 0.55],
			[1900, 0.4],
			[2980, 0.4],
			[4300, 0.5]
		],
		blinks: [1420]
	}
};

export function introExpression(role: IntroRole, now: number): FaceExpressionId {
	let current: FaceExpressionId = rest;
	for (const [at, expression] of ROLES[role].expressions) if (now >= at) current = expression;
	return current;
}

export function introRoleSize(role: IntroRole): number {
	return ROLES[role].size;
}

// The scene is laid out around the lead, in units of a 960 by 600 stage.
const CENTER_Y = -50;
export const INTRO_TITLE_TOP = 52;

export type IntroStage = { width: number; height: number; scale: number };

export function introStage(width: number, height: number): IntroStage {
	const scale = Math.max(0.4, Math.min(width / 720, height / 600, 1.25));
	return { width, height, scale };
}

const toScreen = (stage: IntroStage, [x, y]: Point): Point => [
	stage.width / 2 + x * stage.scale,
	stage.height / 2 + y * stage.scale
];

const lift = (now: number) => easeInOut(seg(now, T.title, T.title + 650));
const groupScale = (now: number) => mix(1, 0.9, lift(now));
const groupY = (now: number) => CENTER_Y + mix(14, -50, lift(now));

function home(role: IntroRole, now: number): Point {
	const s = groupScale(now);
	return [ROLES[role].x * s, groupY(now) + ROLES[role].y * s];
}

/** Follows the slope of the comet painted in the backdrop. */
function cometPoint(stage: IntroStage, u: number): Point {
	const endY = groupY(0);
	const startX = Math.min(-570, -stage.width / 2 / stage.scale - 90);
	const startY = endY + startX * 0.29;
	const a: Point = [startX, startY];
	const b: Point = [startX * 0.63, mix(startY, endY, 0.45)];
	const c: Point = [-180, endY - 14];
	const d: Point = [0, endY];
	const v = 1 - u;
	const at = (i: 0 | 1) =>
		v * v * v * a[i] + 3 * v * v * u * b[i] + 3 * v * u * u * c[i] + u * u * u * d[i];
	return [at(0), at(1)];
}

const cometHead = (now: number) => 1 - Math.pow(1 - seg(now, T.launch, T.land), 2.2);
const cometSize = (head: number) => mix(30, ROLES.lead.size, Math.pow(head, 1.6));
const calm = (now: number) => easeInOut(seg(now, T.land - 250, T.land + 650));

export type IntroSpot = { x: number; y: number; size: number };

export type IntroPose = IntroSpot & {
	opacity: number;
	rotate: number;
	scaleX: number;
	scaleY: number;
	look: number;
	eyes: number;
	glow: number;
};

export type IntroExit = {
	/** Milliseconds since the exit began. */
	elapsed: number;
	targets: Partial<Record<IntroRole, IntroSpot>>;
};

function lookAt(role: Role, now: number): number {
	let look = 0;
	for (const [at, next] of role.looks) look = mix(look, next, easeOut(seg(now, at, at + 220)));
	return look;
}

function squashAt(role: Role, now: number): number {
	let squash = 0;
	for (const [at, amount] of role.nudges) {
		const t = (now - at) / 1000;
		if (t > 0 && t < 0.8) squash += amount * 0.16 * Math.exp(-t * 7) * Math.cos(t * 18);
	}
	return squash;
}

function eyesAt(id: IntroRole, now: number): number {
	let open = id === 'lead' ? overshoot(seg(now, T.wake, T.wake + 260)) : 1;
	for (const at of ROLES[id].blinks) {
		const gap = Math.abs(now - at);
		if (gap < 90) open *= 0.12 + 0.88 * (gap / 90);
	}
	return open;
}

export function introPose(
	id: IntroRole,
	now: number,
	stage: IntroStage,
	exit?: IntroExit
): IntroPose {
	const role = ROLES[id];
	const squash = squashAt(role, now);
	let at = home(id, now);
	let size = role.size * groupScale(now);
	let opacity = 1;
	let rotate = 0;
	let scaleX = 1 + squash * 0.7;
	let scaleY = 1 - squash;
	const glowFrom = id === 'lead' ? T.gather : role.born;
	let glow = easeOut(seg(now, glowFrom, glowFrom + 600));

	if (id === 'lead' && now < T.land) {
		const head = cometHead(now);
		at = cometPoint(stage, head);
		const ahead = cometPoint(stage, head + 0.01);
		size = cometSize(head);
		rotate = (Math.atan2(ahead[1] - at[1], ahead[0] - at[0]) * 180) / Math.PI;
		scaleX = 1 + 0.35 * (1 - head);
		scaleY = 1 / Math.sqrt(scaleX);
		opacity = now > T.launch ? 1 : 0;
		glow = 0.9 * (1 - calm(now));
	} else if (id === 'lead') {
		glow = Math.max(glow, 0.9 * (1 - calm(now)));
	} else {
		const k = seg(now, role.born - 60, role.born + 420);
		size *= overshoot(k);
		opacity = k > 0 ? 1 : 0;
	}

	let [x, y] = toScreen(stage, at);
	size *= stage.scale;
	let look = lookAt(role, now);
	let eyes = eyesAt(id, now);

	if (exit) {
		const target = exit.targets[id];
		glow *= 1 - seg(exit.elapsed, 0, 300);
		if (target && now >= T.land && opacity > 0) {
			const delay = id === 'lead' ? 0 : id === 'left' ? 40 : 80;
			const k = easeInOut(seg(exit.elapsed, delay, delay + 700));
			x = mix(x, target.x, k);
			y = mix(y, target.y, k) - (id === 'lead' ? 0 : Math.sin(Math.PI * k) * 60);
			size = mix(size, target.size, id === 'lead' ? k : easeOut(k));
			if (id !== 'lead') opacity = mix(1, 0.42, k);
			look = mix(look, 0, k);
			eyes = mix(eyes, 1, k);
			scaleX = mix(scaleX, 1, k);
			scaleY = mix(scaleY, 1, k);
		} else {
			const k = easeOut(seg(exit.elapsed, 0, 400));
			opacity *= 1 - k;
			size *= 1 - 0.3 * k;
		}
	}

	return { x, y, size, opacity, rotate, scaleX, scaleY, look, eyes, glow };
}

export function introBackdrop(now: number, exit?: IntroExit) {
	const out = exit?.elapsed;
	return {
		image: mix(INTRO_BACKDROP_OPEN, INTRO_BACKDROP_REST, calm(now)) * easeOut(seg(now, 0, 350)),
		zoom: mix(1.04, 1, easeOut(seg(now, 0, 2600))),
		veil: calm(now),
		hint: seg(now, T.land, T.land + 600),
		scene: out === undefined ? 1 : 1 - easeInOut(seg(out, 80, 600)),
		title: out === undefined ? 1 : 1 - seg(out, 0, 200)
	};
}

export const INTRO_WORDMARK = 'Cometline';

export function introTitle(now: number) {
	const rise = easeOut(seg(now, T.title + 150, T.title + 900));
	return {
		rise: 18 * (1 - rise),
		letters: Array.from(INTRO_WORDMARK, (_, i) =>
			easeOut(seg(now, T.title + 150 + i * 45, T.title + 500 + i * 45))
		),
		tagline: easeOut(seg(now, T.title + 650, T.title + 1200))
	};
}

const n = (value: number) => Math.round(value * 10) / 10;

/** A filled stroke that follows the points and changes width along them. */
function brush(
	points: Point[],
	width: (u: number) => number,
	offset: (u: number) => number = () => 0
): string {
	const near: string[] = [];
	const far: string[] = [];
	points.forEach(([x, y], i) => {
		const u = i / (points.length - 1);
		const a = points[Math.max(0, i - 1)];
		const b = points[Math.min(points.length - 1, i + 1)];
		const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
		const nx = -(b[1] - a[1]) / length;
		const ny = (b[0] - a[0]) / length;
		const half = width(u) / 2;
		const o = offset(u);
		near.push(`${n(x + nx * (o + half))} ${n(y + ny * (o + half))}`);
		far.push(`${n(x + nx * (o - half))} ${n(y + ny * (o - half))}`);
	});
	return `M${near.join('L')}L${far.reverse().join('L')}Z`;
}

const sample = (count: number, at: (u: number) => Point) =>
	Array.from({ length: count + 1 }, (_, i) => at(i / count));

const STRANDS = [
	{ offset: -0.42, from: 0 },
	{ offset: -0.2, from: 14 },
	{ offset: 0.05, from: 0 },
	{ offset: 0.24, from: 18 },
	{ offset: 0.42, from: 6 }
];

export function introTail(now: number, stage: IntroStage) {
	const head = cometHead(now);
	const length = 0.62 * (1 - easeOut(seg(now, T.land - 120, T.land + 380)));
	if (now <= T.launch || length <= 0.01) return null;
	const start = Math.max(-0.3, head - length);
	const points = sample(40, (u) => cometPoint(stage, mix(start, head, u)));
	const width = mix(14, 120, Math.pow(head, 1.6));
	return {
		halo: brush(points, (u) => (width + 50) * Math.pow(u, 1.4)),
		haloOpacity: 0.8 * (1 - calm(now)),
		body: brush(points, (u) => width * Math.pow(u, 2.2)),
		strands: STRANDS.map((strand, i) => ({
			light: i % 2 === 1,
			d: brush(
				points.slice(strand.from),
				(u) => Math.sin(Math.PI * u) * (i % 2 ? 5 : 7) * (0.4 + head),
				(u) => strand.offset * width * (0.5 + u * 0.6)
			)
		}))
	};
}

export function introLine(now: number) {
	const grow = easeOut(seg(now, T.gather - 100, T.gather + 800));
	if (grow <= 0.01) return null;
	const s = groupScale(now);
	const y = groupY(now) + 124 * s;
	const points = sample(60, (t) => {
		const u = t * 2 - 1;
		return [u * 340 * grow * s, y - 26 * u * u * grow + 2 * Math.sin(u * 5 + now / 700)];
	});
	return {
		body: brush(points, (u) => 7 * Math.pow(Math.max(0, Math.sin(Math.PI * u)), 0.7)),
		ink: `M${points
			.slice(8, 50)
			.map(([px, py]) => `${n(px)} ${n(py + 7)}`)
			.join('L')}`
	};
}

const FLIGHTS: {
	from: IntroRole;
	to: IntroRole;
	at: number;
	arc: number;
	message: boolean;
}[] = [
	{ from: 'lead', to: 'left', at: T.gather, arc: 70, message: false },
	{ from: 'lead', to: 'right', at: T.gather + 150, arc: 70, message: false },
	{ from: 'lead', to: 'right', at: T.handoff, arc: 125, message: true },
	{ from: 'right', to: 'lead', at: T.reply, arc: 125, message: true }
];

export type IntroFlight = { x: number; y: number; scale: number; trail: string; message: boolean };

export function introFlights(now: number): IntroFlight[] {
	return FLIGHTS.flatMap((flight) => {
		const k = seg(now, flight.at, flight.at + 420);
		if (k <= 0 || k >= 1) return [];
		const a = home(flight.from, now);
		const b = home(flight.to, now);
		const at = (u: number): Point => [
			mix(a[0], b[0], u),
			mix(a[1], b[1], u) - flight.arc * 4 * u * (1 - u)
		];
		const u = easeInOut(k);
		const [x, y] = at(u);
		return [
			{
				x,
				y,
				scale: flight.message ? 1.25 * Math.min(1, k * 5, (1 - k) * 6) : 1,
				trail: brush(
					sample(16, (v) => at(Math.max(0, u - 0.35 * (1 - v)))),
					(v) => (flight.message ? 8 : 18) * v
				),
				message: flight.message
			}
		];
	});
}
