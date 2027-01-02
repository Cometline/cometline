import { expect, it, vi } from 'vitest';
import { createSetupWizardAuth } from './setup-wizard-auth.svelte';

const api = vi.hoisted(() => ({
	getCodexAuthStatus: vi.fn(),
	startCodexLogin: vi.fn(),
	getXaiAuthStatus: vi.fn(),
	startXaiLogin: vi.fn()
}));
vi.mock('#lib/provider-auth/sign-in.svelte.js', () => ({ providerAuth: api }));

it.each(['Codex', 'Xai'] as const)('refreshes %s status right after sign-in', async (name) => {
	const status = api[`get${name}AuthStatus`];
	let stale = (_: unknown) => {};
	status
		.mockImplementationOnce(() => new Promise((resolve) => (stale = resolve)))
		.mockResolvedValue({ authenticated: true, authPath: '' });
	api[`start${name}Login`].mockResolvedValue({ started: true, message: '' });
	const auth = createSetupWizardAuth();
	// A check that began before sign-in finished must not hide the result.
	void auth[`refresh${name}AuthStatus`]();
	const login = auth[`start${name}Login`]();
	await Promise.resolve();
	stale({ authenticated: false, authPath: '' });
	await login;
	const now = name === 'Codex' ? auth.codexAuthStatus : auth.xaiAuthStatus;
	expect(now?.authenticated).toBe(true);
});
