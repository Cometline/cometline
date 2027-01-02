// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { adoptTokenFromLocation, authHeaders, rememberClientToken } from './client-token';
import { getRuntimeSettings, patchRuntimeSettings } from './settings';

afterEach(() => {
	vi.unstubAllGlobals();
	rememberClientToken('');
	Reflect.deleteProperty(window, 'electronAPI');
});

function capture() {
	const seen: (string | null)[] = [];
	vi.stubGlobal('fetch', async (request: Request) => {
		seen.push(request.headers.get('Authorization'));
		return Response.json({ settings: {}, revision: 'r', action: 'none' });
	});
	return seen;
}

it('sends a browser token only on protected calls', async () => {
	history.replaceState(null, '', '/settings#token=abc');
	adoptTokenFromLocation();
	expect(location.hash).toBe('');
	const seen = capture();
	await getRuntimeSettings();
	await patchRuntimeSettings({});
	expect(seen).toEqual([null, 'Bearer abc']);
});

it('explains a rejected call in a browser', async () => {
	vi.stubGlobal('fetch', async () =>
		Response.json({ error: { code: 'unauthenticated', message: 'no' } }, { status: 401 })
	);
	await expect(patchRuntimeSettings({})).rejects.toThrow('cometmind token');
});

it('prefers the desktop token and asks for it once', async () => {
	rememberClientToken('browser');
	const getClientToken = vi.fn(async () => 'desktop');
	Object.assign(window, { electronAPI: { getClientToken } });
	expect(await authHeaders()).toEqual({ Authorization: 'Bearer desktop' });
	await authHeaders();
	expect(getClientToken).toHaveBeenCalledOnce();
});
