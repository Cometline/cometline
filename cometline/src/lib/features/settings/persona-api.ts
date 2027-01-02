import * as client from '#lib/client/personas.js';
import type { Persona } from '#lib/personas/roster.js';

export type { PersonaSavePayload, SoulReview } from '#lib/client/personas.js';

type Failure = { ok: false; error: string };
export type PersonaActionResult = { ok: true } | Failure;
export type SavePersonaResult = { ok: true; persona: Persona } | Failure;

async function settle<T, R>(
	pending: () => Promise<T>,
	done: (value: T) => R
): Promise<R | Failure> {
	try {
		return done(await pending());
	} catch (error) {
		return { ok: false, error: error instanceof Error ? error.message : String(error) };
	}
}

const saved = (persona: Persona) => ({ ok: true as const, persona });
const done = () => ({ ok: true as const });

/** Persona calls for the settings UI, with failures returned as values. */
export const personaApi = {
	readSoul: (id: string) =>
		settle(
			() => client.getPersonaSoul(id),
			(content) => ({ ok: true as const, content })
		),
	readAvatar: (id: string) =>
		settle(
			() => client.getPersonaAvatar(id),
			(dataUrl) => ({ ok: true as const, dataUrl })
		),
	save: (payload: client.PersonaSavePayload): Promise<SavePersonaResult> =>
		settle(() => client.savePersona(payload), saved),
	install: (id: string): Promise<SavePersonaResult> =>
		settle(() => client.installPersona(id), saved),
	remove: (id: string): Promise<PersonaActionResult> =>
		settle(() => client.deletePersona(id), done),
	reset: (id: string): Promise<PersonaActionResult> =>
		settle(() => client.resetPersona(id), done),
	listSoulReviews: () => client.listSoulReviews(),
	approveSoulProposal: (id: string): Promise<PersonaActionResult> =>
		settle(() => client.approveSoulProposal(id), done),
	rejectSoulProposal: (id: string): Promise<PersonaActionResult> =>
		settle(() => client.rejectSoulProposal(id), done),
	restoreSoulHistory: (id: string, entryId: string): Promise<PersonaActionResult> =>
		settle(() => client.restoreSoulHistory(id, entryId), done)
};

export type PersonaApi = typeof personaApi;
