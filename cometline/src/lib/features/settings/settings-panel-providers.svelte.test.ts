import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProviderConfig, ProviderSettings } from '#lib/types.js';

const fetchProviderModels = vi.hoisted(() => vi.fn());
vi.mock('#lib/client/settings.js', async (original) => ({
	...(await original<object>()),
	fetchProviderModels
}));

const auth = vi.hoisted(() => ({
	getCodexAuthStatus: vi.fn(),
	startCodexLogin: vi.fn(),
	getXaiAuthStatus: vi.fn(),
	startXaiLogin: vi.fn()
}));
vi.mock('#lib/provider-auth/sign-in.svelte.js', () => ({ providerAuth: auth }));

vi.mock('#lib/client/cometmind.js', () => ({
	lookupModelCatalog: vi.fn(() => Promise.resolve([]))
}));

import { createSettingsPanelProviders } from './settings-panel-providers.svelte';
import { defaultSettings } from '#lib/features/settings/schema.js';

function provider(id: string, patch: Partial<ProviderConfig> = {}): ProviderConfig {
	return {
		id,
		name: id,
		method: 'openai-compatible',
		enabled: true,
		baseURL: `https://${id}.test/v1`,
		apiKey: 'k',
		selectedModel: '',
		models: [],
		enabledModels: [],
		...patch
	};
}

function setup(providers: ProviderConfig[], selectedId = providers[0].id) {
	const settingsController = {
		draft: { ...defaultSettings(), providers } as ProviderSettings,
		selectedProviderId: selectedId,
		get selectedProvider() {
			return this.draft.providers.find((p) => p.id === this.selectedProviderId);
		},
		status: ''
	};
	const controller = createSettingsPanelProviders(settingsController);
	return {
		controller,
		settingsController,
		select: (id: string) => (settingsController.selectedProviderId = id),
		find: (id: string) => settingsController.draft.providers.find((p) => p.id === id)!
	};
}

describe('settings panel providers: fetching models', () => {
	beforeEach(() => {
		fetchProviderModels.mockReset();
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('writes the result to the provider that was fetched, not the one selected later', async () => {
		const { controller, select, find } = setup([provider('a'), provider('b')]);
		let finish: (value: string[]) => void = () => {};
		fetchProviderModels.mockReturnValue(new Promise((resolve) => (finish = resolve)));

		const pending = controller.fetchModels();
		select('b');
		finish(['m1', 'm2']);
		await pending;

		expect(find('a').models).toEqual(['m1', 'm2']);
		expect(find('b').models).toEqual([]);
	});

	it('keeps models added while the fetch was running', async () => {
		const { controller, find } = setup([
			provider('a', { models: ['old'], enabledModels: ['old'], selectedModel: 'old' })
		]);
		let finish: (value: string[]) => void = () => {};
		fetchProviderModels.mockReturnValue(new Promise((resolve) => (finish = resolve)));

		const pending = controller.fetchModels();
		controller.addModel('typed-during-fetch');
		finish(['old', 'new']);
		await pending;

		expect(find('a').models).toEqual(['old', 'new', 'typed-during-fetch']);
		expect(find('a').enabledModels).toEqual(['old', 'typed-during-fetch']);
	});

	it('keeps a disabled manual model across refetches and drops retired fetched ones', async () => {
		const { controller, find } = setup([provider('a')]);
		controller.addModel('hand');
		controller.toggleModel('hand');
		expect(find('a').enabledModels).toEqual([]);

		fetchProviderModels.mockResolvedValueOnce(['x', 'y']);
		await controller.fetchModels();
		fetchProviderModels.mockResolvedValueOnce(['y']);
		await controller.fetchModels();

		expect(find('a').models).toEqual(['y', 'hand']);
		expect(find('a').manualModels).toEqual(['hand']);
	});

	it('removes a manual model for good, but not a fetched one', async () => {
		const { controller, find } = setup([provider('a')]);
		fetchProviderModels.mockResolvedValue(['x']);
		controller.addModel('hand');
		await controller.fetchModels();

		controller.removeModel('x');
		controller.removeModel('hand');
		expect(find('a').models).toEqual(['x']);
		expect(find('a').enabledModels).toEqual([]);
		expect(find('a').manualModels).toEqual([]);

		await controller.fetchModels();
		expect(find('a').models).toEqual(['x']);
	});

	it('drops manual marks for models that a method switch cleared', () => {
		const { controller, find } = setup([provider('a')]);
		controller.addModel('hand');
		controller.setSelectedMethod('opencode-go');
		expect(find('a').models).toEqual([]);
		expect(find('a').manualModels).toEqual([]);
	});

	it('leaves the draft alone and reports nothing thrown when the fetch fails', async () => {
		const { controller, find, settingsController } = setup([
			provider('a', { models: ['keep'], enabledModels: ['keep'] })
		]);
		fetchProviderModels.mockRejectedValue(new Error('401: bad key'));
		await expect(controller.fetchModels()).resolves.toBeUndefined();
		expect(find('a').models).toEqual(['keep']);
		expect(settingsController.status).toBe('');
	});
});

describe('settings panel providers: sign-in', () => {
	it('signs in without Electron and refreshes the status', async () => {
		const signedIn = { authenticated: true, authPath: '' };
		auth.getCodexAuthStatus.mockResolvedValue(signedIn);
		auth.getXaiAuthStatus.mockResolvedValue(signedIn);
		auth.startCodexLogin.mockResolvedValue({ started: true, message: 'done' });
		auth.startXaiLogin.mockResolvedValue({ started: true, message: 'done' });
		const { controller, settingsController } = setup([provider('a')]);
		await controller.startCodexLogin();
		await controller.startXaiLogin();
		expect(controller.codexAuthStatus).toEqual(signedIn);
		expect(controller.xaiAuthStatus).toEqual(signedIn);
		expect(settingsController.status).toBe('done');
	});
});
