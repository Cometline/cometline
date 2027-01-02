// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { providerAuth, signInDialog } from '#lib/provider-auth/sign-in.svelte.js';
import ProviderSignInDialog from './ProviderSignInDialog.svelte';

const api = vi.hoisted(() => ({
	getSignInStatus: vi.fn(),
	startSignIn: vi.fn(),
	getSignIn: vi.fn(),
	cancelSignIn: vi.fn(),
	submitSignInRedirect: vi.fn()
}));
vi.mock('#lib/client/provider-auth.js', () => api);

const flow = (provider: string, method: string, extra = {}) => ({
	id: `${provider}-${method}`,
	provider,
	method,
	status: 'pending',
	url: 'https://auth.test/go',
	user_code: method === 'device' ? 'ABCD-1234' : undefined,
	callback_listening: method === 'browser',
	expires_at: 0,
	...extra
});

beforeEach(() => {
	vi.resetAllMocks();
	HTMLDialogElement.prototype.showModal = function () {
		this.open = true;
	};
	HTMLDialogElement.prototype.close = function () {
		this.open = false;
	};
	api.startSignIn.mockImplementation(async (p, m) => flow(p, m));
	api.cancelSignIn.mockResolvedValue({});
	api.getSignIn.mockImplementation(async (f) => f);
	render(ProviderSignInDialog);
});
afterEach(() => {
	signInDialog.cancel();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('provider sign-in', () => {
	it('shows the device code and resolves once approved', async () => {
		vi.useFakeTimers();
		const open = vi.spyOn(window, 'open').mockReturnValue(null);
		api.getSignIn.mockImplementation(async (f) => ({ ...f, status: 'succeeded' }));
		const done = providerAuth.startXaiLogin();
		await vi.advanceTimersByTimeAsync(0);
		expect(screen.getByText('ABCD-1234')).toBeTruthy();
		await fireEvent.click(screen.getByRole('button', { name: 'Open Grok' }));
		expect(open).toHaveBeenCalledWith('https://auth.test/go', '_blank', 'noopener,noreferrer');
		await vi.advanceTimersByTimeAsync(2000);
		expect((await done).started).toBe(true);
		expect(screen.queryByRole('dialog')).toBeNull();
	});

	it('finishes with a pasted redirect and keeps going after a bad one', async () => {
		api.submitSignInRedirect
			.mockRejectedValueOnce(new Error('Wrong address'))
			.mockImplementation(async (f) => ({ ...f, status: 'succeeded' }));
		const done = providerAuth.startCodexLogin();
		const input = await screen.findByLabelText(/paste it here/);
		await fireEvent.input(input, { target: { value: 'http://localhost:1455/x' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Finish sign-in' }));
		expect(await screen.findByRole('alert')).toHaveTextContent('Wrong address');
		await fireEvent.click(screen.getByRole('button', { name: 'Finish sign-in' }));
		expect((await done).started).toBe(true);
		expect(api.submitSignInRedirect).toHaveBeenLastCalledWith(
			expect.objectContaining({ id: 'codex-browser' }),
			'http://localhost:1455/x'
		);
	});

	it('switches Codex to a device code and cancels on Escape', async () => {
		const below = vi.fn();
		const done = providerAuth.startCodexLogin();
		await fireEvent.click(await screen.findByRole('button', { name: /one-time code/ }));
		expect(await screen.findByText('ABCD-1234')).toBeTruthy();
		window.addEventListener('keydown', below);
		await fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
		window.removeEventListener('keydown', below);
		expect(below).not.toHaveBeenCalled();
		expect(await done).toEqual({ started: false, message: '' });
		expect(api.cancelSignIn).toHaveBeenCalledWith(
			expect.objectContaining({ id: 'codex-device' })
		);
	});

	it('reports failures', async () => {
		api.getSignInStatus.mockRejectedValue(new Error('offline'));
		expect(await providerAuth.getCodexAuthStatus()).toMatchObject({
			authenticated: false,
			error: 'offline'
		});
		api.startSignIn.mockRejectedValue(new Error('nope'));
		await expect(providerAuth.startXaiLogin()).rejects.toThrow('nope');
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
	});
});
