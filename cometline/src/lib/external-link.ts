export function openExternalLink(url: string): void {
	if (!url) return;
	const api = window.electronAPI?.openExternal;
	if (api) {
		void api(url);
		return;
	}
	window.open(url, '_blank', 'noopener,noreferrer');
}
