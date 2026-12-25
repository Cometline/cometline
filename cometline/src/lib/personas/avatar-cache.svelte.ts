import { builtinPersonaAvatarSrc } from './builtins';
import type { ResolvedPersona } from './index';

/**
 * Reactive cache for custom persona avatar images. Builtin persona avatars
 * are static bundled assets and don't need caching; custom persona avatars
 * live under `~/.cometmind/personas/<id>/` and must be read via IPC as a
 * base64 data URL (see `readWorkspaceFileForPreview` in electron/src/app.ts for
 * the analogous, already-shipped pattern this mirrors).
 */
function createPersonaAvatarCache() {
	let cache = $state<Record<string, string>>({});
	const pending = new Set<string>();

	async function ensureCustomAvatar(id: string) {
		if (cache[id] || pending.has(id)) return;
		if (!window.electronAPI?.readPersonaAvatar) return;
		pending.add(id);
		try {
			const result = await window.electronAPI.readPersonaAvatar(id);
			if (result.ok) {
				cache = { ...cache, [id]: result.dataUrl };
			}
		} catch {
			/* ignore */
		} finally {
			pending.delete(id);
		}
	}

	function avatarSrcFor(resolved: ResolvedPersona, size: 96 | 192 | 384 = 192): string {
		const cached = cache[resolved.id];
		if (cached) return cached;
		if (resolved.kind === 'custom' || resolved.kind === 'builtin') {
			void ensureCustomAvatar(resolved.id);
		}
		if (resolved.kind === 'builtin') {
			return builtinPersonaAvatarSrc(resolved.id, size);
		}
		return builtinPersonaAvatarSrc('minako', size);
	}

	function invalidate(id: string) {
		if (!(id in cache)) return;
		const next = { ...cache };
		delete next[id];
		cache = next;
	}

	return { avatarSrcFor, ensureCustomAvatar, invalidate };
}

export const personaAvatarCache = createPersonaAvatarCache();
