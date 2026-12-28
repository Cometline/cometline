import type { FaceHairId, FaceSpec } from './face-token';

/** Butter-blonde. The one new paint, kept out of Svelte so colour lint stays clean. */
export const FACE_HAIR = '#f0d36a';
export const FACE_HAIR_SHADE = '#d4b24a';

export type FaceHair = {
	id: FaceHairId;
	/** Side locks, drawn under the cap so the roots stay covered. */
	locks: readonly string[];
	cap: string;
	hatch: string;
};

const HAIR: Record<FaceHairId, FaceHair> = {
	minako: {
		id: 'minako',
		locks: [
			// Left wave, hanging past the blob. Open at the bottom so it is not a hem.
			'M7.2 7.6 C3.6 9.4 1.6 13.6 3.2 17.2 C1.4 20.4 1.8 24.6 3.6 27.6 C4.6 30.8 7.4 31.6 8.4 29.0 C6.6 26.2 5.6 22.6 6.8 19.0 C4.8 15.6 5.2 11.6 8.0 8.6 Z',
			// Right wave, a little shorter and offset so the pair does not read as a skirt.
			'M24.8 7.8 C28.6 9.8 30.6 14.0 29.0 17.6 C30.8 20.8 30.2 25.0 28.4 28.0 C27.4 30.8 24.6 31.4 23.6 29.0 C25.4 26.4 26.4 23.0 25.2 19.4 C27.2 16.0 26.8 12.0 24.0 9.0 Z'
		],
		cap: 'M3.6 10.0 C2.2 5.0 7.0 0.2 16 0.1 C25.0 0.2 30.0 5.2 28.6 10.2 C27.2 10.6 25.0 10.0 22.6 9.6 C18.8 12.8 14.4 14.0 10.6 12.8 C7.4 11.8 5.2 11.0 3.6 10.0 Z',
		hatch: 'M8.4 4.0 C11.0 2.6 13.6 2.4 15.8 3.2 M17.6 2.6 C20.2 2.2 22.6 3.0 24.4 4.6 M18.8 11.4 C16.4 12.6 13.6 12.8 11.2 12.0 M4.6 16.5 C3.6 19.5 3.8 23 5.2 26 M27.4 16.8 C28.4 19.8 28.2 23.2 26.8 26'
	},
	souma: {
		id: 'souma',
		locks: [],
		cap: 'M6.0 12.6 C5.0 8.8 6.6 6.0 9.4 5.0 C7.2 2.8 9.0 1.0 11.6 2.8 C12.2 -0.2 15.8 -1.0 17.2 1.8 C19.8 0.4 22.2 2.2 21.6 4.4 C25.2 5.0 27.2 8.0 26.2 11.4 C23.6 13.8 20.0 14.2 16.8 12.4 C13.4 11.2 9.8 13.8 6.0 12.6 Z',
		hatch: 'M10.4 6.6 C12.4 5.6 14.2 5.4 15.8 6.2 M17.2 5.8 C19.0 5.4 20.6 6.0 21.8 7.0 M17.4 11.8 C15.2 12.8 12.8 12.6 11.0 11.8'
	}
};

export function faceHair(id: FaceHairId): FaceHair {
	return HAIR[id];
}

/** Hair follows the persona, and only on Orb's circle and cobalt. */
export function faceHairId(spec: FaceSpec, seed: string): FaceHairId | undefined {
	if (spec.hair) return spec.hair;
	const persona = seed.split(':')[0];
	if (persona !== 'minako' && persona !== 'souma') return;
	if (spec.shape !== 'circle' || spec.color !== 'cobalt') return;
	return persona;
}

/** Shift hair so the cap stays on the crown of the current morphed body. */
export function hairAnchor(body: string): number {
	const nums = body.match(/-?\d*\.?\d+/g);
	if (!nums) return 0;
	let top = 32;
	for (let i = 1; i < nums.length; i += 2) top = Math.min(top, Number(nums[i]));
	return Math.round((top - 3.6) * 100) / 100;
}
