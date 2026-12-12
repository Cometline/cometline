import { openExternalLink } from '#lib/external-link.js';
import { shellStore } from '#lib/stores/shell.svelte.js';

export { isHttpUrl, normalizeUserUrl } from '#lib/http-url.js';

export function prefersExternalBrowser(event: { metaKey: boolean; ctrlKey: boolean }): boolean {
	return event.metaKey || event.ctrlKey;
}

export function openLink(rawUrl: string, options?: { external?: boolean }): void {
	if (!rawUrl) return;
	try {
		const parsed = new URL(String(rawUrl));
		if (parsed.protocol === 'mailto:') {
			openExternalLink(rawUrl);
			return;
		}
		if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
			if (!options?.external && window.electronAPI?.setWorkspacePanelOpen) {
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
