import { settingsStore } from '#lib/stores/settings.svelte.js';
import type { CustomPersona } from '#lib/types.js';
import { createPersonaRoster, type Persona } from './roster';

export interface PersonaView extends Persona {
	/** Uploaded image as a data URL. Empty until it loads or when there is none. */
	readonly avatarSrc: string;
	readonly hasImageAvatar: boolean;
}

let images = $state<Record<string, string>>({});
const pending: Record<string, symbol> = Object.create(null);

async function loadImage(id: string) {
	if (Object.hasOwn(images, id) || pending[id]) return;
	if (typeof window === 'undefined' || !window.electronAPI?.readPersonaAvatar) return;
	const request = Symbol();
	pending[id] = request;
	try {
		const result = await window.electronAPI.readPersonaAvatar(id);
		if (result.ok && pending[id] === request) {
			images = { ...images, [id]: result.dataUrl };
		}
	} catch {
		/* ignore */
	} finally {
		if (pending[id] === request) delete pending[id];
	}
}

function invalidateAvatar(id: string) {
	delete pending[id];
	const next = { ...images };
	delete next[id];
	images = next;
}

function present(persona: Persona): PersonaView {
	const hasImageAvatar = !persona.avatarToken.trim();
	return {
		...persona,
		hasImageAvatar,
		// Load lazily so listing members does not fetch every image.
		get avatarSrc() {
			if (!hasImageAvatar) return '';
			if (Object.hasOwn(images, persona.id)) return images[persona.id];
			void loadImage(persona.id);
			return '';
		}
	};
}

const presentRows = (rows: readonly CustomPersona[] | undefined) =>
	createPersonaRoster(rows, present);

const live = $derived(presentRows(settingsStore.settings.app.personas.custom));

/** The roster in the current settings, ready to render. */
export const personaRoster = {
	get members() {
		return live.members;
	},
	get spaces() {
		return live.spaces;
	},
	/** The persona selected in settings. */
	get current() {
		return live.resolveSpace(settingsStore.settings.app.personaId);
	},
	findMember: (id: unknown) => live.findMember(id),
	findSpace: (id: unknown) => live.findSpace(id),
	resolveSpace: (id: unknown) => live.resolveSpace(id),
	/** The same view over rows a component receives as props. */
	forRows: presentRows,
	invalidateAvatar
};
