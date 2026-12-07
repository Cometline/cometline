import { openExternalLink } from '#lib/external-link.js';
import { shellStore } from '#lib/stores/shell.svelte.js';

export { isHttpUrl, normalizeUserUrl } from '#lib/http-url.js';

export function openLink(rawUrl: string): void {
	if (!rawUrl) return;
	try {
		const parsed = new URL(String(rawUrl));
		if (parsed.protocol === 'mailto:') {
			openExternalLink(rawUrl);
			return;
		}
		if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
			if (window.electronAPI?.setWorkspacePanelOpen) {
				shellStore.openWorkspacePanelUrlForActive(String(rawUrl));
				return;
			}
			openExternalLink(rawUrl);
		}
	} catch {
		/* ignore */
	}
	/* ignore */
}
