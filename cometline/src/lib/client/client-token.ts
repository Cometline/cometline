const STORAGE_KEY = 'cometmind-client-token';

let desktopToken: Promise<string> | undefined;

function stored(): string {
	try {
		return sessionStorage.getItem(STORAGE_KEY) ?? '';
	} catch {
		return '';
	}
}

/** Takes a `#token=...` fragment out of the address bar and remembers it for this tab. */
export function adoptTokenFromLocation() {
	if (typeof location === 'undefined' || typeof history === 'undefined') return;
	const token = new URLSearchParams(location.hash.slice(1)).get('token');
	if (!token) return;
	rememberClientToken(token);
	history.replaceState(history.state, '', location.pathname + location.search);
}

/** Remembers the token an operator supplied in a browser. */
export function rememberClientToken(token: string) {
	try {
		if (token.trim()) sessionStorage.setItem(STORAGE_KEY, token.trim());
		else sessionStorage.removeItem(STORAGE_KEY);
	} catch {
		/* storage is unavailable */
	}
}

/** Whether this client needs an operator to supply a token. */
export const needsOperatorToken = () =>
	typeof window !== 'undefined' && !window.electronAPI?.getClientToken;

/** The credential for changing runtime configuration, or '' when there is none. */
export async function clientToken(): Promise<string> {
	const desktop = typeof window !== 'undefined' ? window.electronAPI?.getClientToken : undefined;
	if (!desktop) return stored();
	desktopToken ??= desktop().catch(() => {
		desktopToken = undefined;
		return '';
	});
	return desktopToken;
}

export async function authHeaders(): Promise<Record<string, string>> {
	const token = await clientToken();
	return token ? { Authorization: `Bearer ${token}` } : {};
}
