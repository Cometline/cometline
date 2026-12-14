export function isMacPlatform(platform: string = navigator.platform): boolean {
	return platform.toLowerCase().includes('mac');
}
