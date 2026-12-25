import { personaAvatarSrc, type ResolvedPersona } from './index';

/**
 * Reactive cache for custom persona avatar images. Builtin persona avatars
 * are static bundled assets and don't need caching; custom persona avatars
 * live under `~/.cometmind/personas/<id>/` and must be read via IPC as a
 * base64 data URL (see `readWorkspaceFileForPreview` in electron/src/app.ts for
 * the analogous, already-shipped pattern this mirrors).
 */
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

	function avatarSrcFor(resolved: ResolvedPersona, size: 96 | 192 | 384 = 192): string {
		if (
			resolved.kind === 'custom' &&
			resolved.persona.avatarPath &&
			!resolved.persona.avatarToken
		) {
			if (Object.hasOwn(cache, resolved.id)) return cache[resolved.id];
			void ensureCustomAvatar(resolved.id);
		}
		return personaAvatarSrc(resolved, size);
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
