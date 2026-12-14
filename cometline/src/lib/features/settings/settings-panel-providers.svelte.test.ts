import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProviderConfig, ProviderSettings } from '#lib/types.js';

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
	let draft: ProviderSettings = { ...defaultSettings(), providers };
	let selectedProviderId = selectedId;
	const settingsController = { status: '' };
	const controller = createSettingsPanelProviders({
		getDraft: () => draft,
		setDraft: (next) => (draft = next),
		setSelectedProviderId: (id) => (selectedProviderId = id),
		getSelectedProvider: () => draft.providers.find((p) => p.id === selectedProviderId),
		settingsController: settingsController as never
	});
	return {
		controller,
		settingsController,
		select: (id: string) => (selectedProviderId = id),
		find: (id: string) => draft.providers.find((p) => p.id === id)!
	};
}

describe('settings panel providers: fetching models', () => {
	const fetchProviderModels = vi.fn();

	beforeEach(() => {
		fetchProviderModels.mockReset();
		vi.stubGlobal('window', { electronAPI: { fetchProviderModels } });
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('writes the result to the provider that was fetched, not the one selected later', async () => {
		const { controller, select, find } = setup([provider('a'), provider('b')]);
		let finish: (value: { models: string[] }) => void = () => {};
		fetchProviderModels.mockReturnValue(new Promise((resolve) => (finish = resolve)));

		const pending = controller.fetchModels();
		select('b');
		finish({ models: ['m1', 'm2'] });
		await pending;

		expect(find('a').models).toEqual(['m1', 'm2']);
		expect(find('b').models).toEqual([]);
	});

	it('keeps models added while the fetch was running', async () => {
		const { controller, find } = setup([
			provider('a', { models: ['old'], enabledModels: ['old'], selectedModel: 'old' })
		]);
		let finish: (value: { models: string[] }) => void = () => {};
		fetchProviderModels.mockReturnValue(new Promise((resolve) => (finish = resolve)));

		const pending = controller.fetchModels();
		controller.addModel('typed-during-fetch');
		finish({ models: ['old', 'new'] });
		await pending;

		expect(find('a').models).toEqual(['old', 'new', 'typed-during-fetch']);
		expect(find('a').enabledModels).toEqual(['old', 'typed-during-fetch']);
	});

	it('keeps a disabled manual model across refetches and drops retired fetched ones', async () => {
		const { controller, find } = setup([provider('a')]);
		controller.addModel('hand');
		controller.toggleModel('hand');
		expect(find('a').enabledModels).toEqual([]);

		fetchProviderModels.mockResolvedValueOnce({ models: ['x', 'y'] });
		await controller.fetchModels();
		fetchProviderModels.mockResolvedValueOnce({ models: ['y'] });
		await controller.fetchModels();

		expect(find('a').models).toEqual(['y', 'hand']);
		expect(find('a').manualModels).toEqual(['hand']);
	});

	it('removes a manual model for good, but not a fetched one', async () => {
		const { controller, find } = setup([provider('a')]);
		fetchProviderModels.mockResolvedValue({ models: ['x'] });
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
