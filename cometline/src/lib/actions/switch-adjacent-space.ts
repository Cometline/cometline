import { activeSpaceId, switchSpace } from '#lib/actions/switch-space.js';
import { listPersonaChoices } from '#lib/personas/people.js';
import { settingsStore } from '#lib/stores/settings.svelte.js';

export function switchAdjacentSpace(direction: 'prev' | 'next') {
	const ids = listPersonaChoices(settingsStore.settings.app.personas.custom).map(
		(persona) => persona.id
	);
	const index = ids.indexOf(activeSpaceId());
	if (index < 0) return;
	const next = index + (direction === 'next' ? 1 : -1);
	if (next < 0 || next >= ids.length) return;
	void switchSpace(ids[next]);
}
