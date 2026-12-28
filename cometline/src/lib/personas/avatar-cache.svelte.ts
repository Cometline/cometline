import type { ResolvedPersona } from './index';

function createPersonaAvatarCache() {
	let cache = $state<Record<string, string>>({});
	const pending: Record<string, symbol> = Object.create(null);

	async function ensureCustomAvatar(id: string) {
		if (Object.hasOwn(cache, id) || pending[id]) return;
		if (typeof window === 'undefined' || !window.electronAPI?.readPersonaAvatar) return;
		const request = Symbol();
		pending[id] = request;
		try {
			const result = await window.electronAPI.readPersonaAvatar(id);
			if (result.ok && pending[id] === request) {
				cache = { ...cache, [id]: result.dataUrl };
			}
		} catch {
			/* ignore */
		} finally {
			if (pending[id] === request) delete pending[id];
		}
	}

	function avatarSrcFor(resolved: ResolvedPersona): string {
		if (
			resolved.kind === 'custom' &&
			resolved.persona.avatarPath &&
			!resolved.persona.avatarToken
		) {
			if (Object.hasOwn(cache, resolved.id)) return cache[resolved.id];
			void ensureCustomAvatar(resolved.id);
		}
		return '';
	}

	function invalidate(id: string) {
		delete pending[id];
		const next = { ...cache };
		delete next[id];
		cache = next;
	}

	return { avatarSrcFor, ensureCustomAvatar, invalidate };
}

export const personaAvatarCache = createPersonaAvatarCache();
