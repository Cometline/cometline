export type RuntimePlatform = 'mac' | 'other';

type ProcessLike = { platform?: string; versions?: { electron?: string } };
type NavigatorLike = { userAgent?: string; platform?: string };

/**
 * Which desktop platform the app is running on. Only a real Electron runtime
 * on Linux/Windows reports `other`; tests, Storybook, plain browsers, and
 * macOS keep the historical macOS behavior.
 */
export function currentRuntimePlatform(): RuntimePlatform {
	const proc = (globalThis as { process?: ProcessLike }).process;
	if (proc?.versions?.electron && typeof proc.platform === 'string') {
		return proc.platform === 'darwin' ? 'mac' : 'other';
	}
	const nav = (globalThis as { navigator?: NavigatorLike }).navigator;
	if (nav?.userAgent?.includes('Electron/')) {
		return String(nav.platform ?? '')
			.toLowerCase()
			.includes('mac')
			? 'mac'
			: 'other';
	}
	return 'mac';
}

/** Tags <html data-platform="mac|other"> so CSS can drop macOS-only chrome. */
export function applyRuntimePlatformAttribute(doc: Document | undefined = globalThis.document) {
	if (!doc?.documentElement) return;
	doc.documentElement.dataset.platform = currentRuntimePlatform();
}
