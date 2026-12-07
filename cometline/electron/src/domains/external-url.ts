export function isExternallyOpenableUrl(rawUrl: unknown) {
	try {
		const parsed = new URL(String(rawUrl));
		return ['http:', 'https:', 'mailto:'].includes(parsed.protocol);
	} catch {
		return false;
	}
}
