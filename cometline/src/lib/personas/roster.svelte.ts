import { getPersonaAvatar } from '#lib/client/personas.js';
import { settingsStore } from '#lib/stores/settings.svelte.js';
import { createPersonaRoster, type Persona, type PersonaSnapshot } from './roster';

export interface PersonaView extends Persona {
	/** Uploaded image as a data URL. Empty until it loads or when there is none. */
	readonly avatarSrc: string;
	readonly hasImageAvatar: boolean;
}

// Keyed by persona and revision, so a replaced image loads again by itself.
let images = $state<Record<string, string>>({});
const pending = new Set<string>();

async function loadImage(id: string, key: string) {
	if (Object.hasOwn(images, key) || pending.has(key)) return;
	pending.add(key);
	try {
		const src = await getPersonaAvatar(id);
		const kept = Object.entries(images).filter(([other]) => !other.startsWith(`${id}\n`));
		images = { ...Object.fromEntries(kept), [key]: src };
	} catch {
		/* ignore */
	} finally {
		pending.delete(key);
	}
}

function present(persona: Persona): PersonaView {
	const hasImageAvatar = !persona.avatarToken.trim();
	const key = `${persona.id}\n${persona.avatarRevision}`;
	return {
		...persona,
		hasImageAvatar,
		// Load lazily so listing members does not fetch every image.
		get avatarSrc() {
			if (!hasImageAvatar) return '';
			if (Object.hasOwn(images, key)) return images[key];
			void loadImage(persona.id, key);
			return '';
		}
	};
}

const presentSnapshot = (snapshot: PersonaSnapshot | undefined) =>
	createPersonaRoster(snapshot, present);

const live = $derived(presentSnapshot(settingsStore.settings.app.personas));

/** The roster CometMind served, ready to render. */
export const personaRoster = {
	get members() {
		return live.members;
	},
	get spaces() {
		return live.spaces;
	},
	/** The persona this client has open. */
	get current() {
		return live.resolveSpace(settingsStore.settings.app.personaId);
	},
	findMember: (id: unknown) => live.findMember(id),
	findSpace: (id: unknown) => live.findSpace(id),
	resolveSpace: (id: unknown) => live.resolveSpace(id),
	/** The same view over a snapshot a component receives as props. */
	forSnapshot: presentSnapshot
};
