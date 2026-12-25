import type { Session } from '#lib/types.js';

// A gesture can preview a neighbor without changing the owner of new requests.
export const foreground = $state({
	id: 'minako',
	preview: null as { id: string; sessions: Session[] } | null,
	switching: false
});
