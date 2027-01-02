import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProviderSettings } from '#lib/types.js';

const mocks = vi.hoisted(() => ({
	lookupModelCatalog: vi.fn(),
	patch: vi.fn(),
	listPersonas: vi.fn(),
	fetchProviderModels: vi.fn()
}));

vi.mock('#lib/client/cometmind.js', () => ({
	lookupModelCatalog: mocks.lookupModelCatalog
}));

vi.mock('#lib/client/personas.js', () => ({
	patchPersonaPreferences: mocks.patch,
	listPersonas: mocks.listPersonas
}));

vi.mock('#lib/client/settings.js', () => ({
	fetchProviderModels: mocks.fetchProviderModels,
	getRuntimeSettings: vi.fn(async () => {
		throw new Error('down');
	}),
	patchRuntimeSettings: vi.fn()
}));

import { rosterWith } from '#lib/personas/roster.test-helper.js';
import { settingsStore } from './settings.svelte';
import { modelStore } from './model.svelte';
import { defaultSettings } from '#lib/features/settings/schema.js';

describe('settingsStore.refreshModelLimits', () => {
	beforeEach(() => {
		mocks.lookupModelCatalog.mockReset();
	});

	it('restores model capabilities after an early sidecar lookup fails', async () => {
		mocks.lookupModelCatalog
			.mockRejectedValueOnce(new Error('sidecar is starting'))
			.mockResolvedValueOnce([
				{
					model_id: 'o3',
					context: 200_000,
					output: 100_000,
					limit_source: 'catalog',
					vision: false,
					vision_known: true,
					input_modalities: ['text'],
					reasoning_effort_options: ['low', 'medium', 'high']
				}
			]);

		const settings: ProviderSettings = {
			...defaultSettings(),
			providers: [
				{
					id: 'openai',
					name: 'OpenAI',
					method: 'openai',
					enabled: true,
					baseURL: '',
					apiKey: '',
					models: ['o3'],
					enabledModels: ['o3'],
					selectedModel: 'o3'
				}
			],
			defaultProviderId: 'openai',
			defaultModelId: 'o3'
		};

		settingsStore.apply(settings);
		await settingsStore.refreshModelLimits();

		expect(mocks.lookupModelCatalog).toHaveBeenCalledTimes(2);
		expect(modelStore.selected?.reasoningEffortOptions).toEqual(['low', 'medium', 'high']);
	});
});

describe('settingsStore.fetchModelsFor', () => {
	const provider = {
		id: 'custom',
		name: 'Custom',
		method: 'openai-compatible' as const,
		enabled: true,
		baseURL: 'https://x.test/v1',
		apiKey: 'k',
		selectedModel: 'hand-added',
		models: ['hand-added'],
		enabledModels: ['hand-added'],
		manualModels: ['hand-added']
	};
	const other = { ...provider, id: 'other', name: 'Other' };
	const { fetchProviderModels } = mocks;

	beforeEach(() => {
		vi.useFakeTimers();
		mocks.lookupModelCatalog.mockReset().mockResolvedValue([]);
		fetchProviderModels.mockReset();
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it('returns the provider list as fetched and leaves merging to the caller', async () => {
		fetchProviderModels.mockResolvedValue(['b', 'a']);
		expect(await settingsStore.fetchModelsFor(provider)).toEqual(['b', 'a']);
		expect(settingsStore.modelFetchStatus(provider)).toEqual({
			fetching: false,
			attempt: 0,
			failure: null
		});
	});

	it('looks up limits for fetched and manual models', async () => {
		fetchProviderModels.mockResolvedValue(['b']);
		await settingsStore.fetchModelsFor(provider);
		expect(mocks.lookupModelCatalog).toHaveBeenCalledWith(
			expect.objectContaining({ modelIds: ['b', 'hand-added'] })
		);
	});

	it('retries network failures with backoff, then stops and records the failure', async () => {
		fetchProviderModels.mockRejectedValue(new Error('Failed to reach https://x.test: down'));
		const done = settingsStore.fetchModelsFor(provider).catch((e: unknown) => e);
		await vi.advanceTimersByTimeAsync(1000 + 2000 + 4000);
		const failure = await done;
		expect(fetchProviderModels).toHaveBeenCalledTimes(4);
		expect(failure).toMatchObject({ attempts: 4 });
		expect(settingsStore.modelFetchStatus(provider)).toEqual({
			fetching: false,
			attempt: 0,
			failure: { message: 'Failed to reach https://x.test: down', attempts: 4 }
		});
		expect(settingsStore.isFetchingModels).toBe(false);

		await vi.advanceTimersByTimeAsync(60_000);
		expect(fetchProviderModels).toHaveBeenCalledTimes(4);
	});

	it('does not retry a rejected key and clears the failure on the next success', async () => {
		fetchProviderModels.mockRejectedValueOnce(new Error('401: bad key'));
		await expect(settingsStore.fetchModelsFor(provider)).rejects.toThrow('401: bad key');
		expect(fetchProviderModels).toHaveBeenCalledTimes(1);
		expect(settingsStore.modelFetchStatus(provider).failure?.attempts).toBe(1);

		fetchProviderModels.mockResolvedValueOnce(['a']);
		await settingsStore.fetchModelsFor(provider);
		expect(settingsStore.modelFetchStatus(provider).failure).toBeNull();
	});

	it('tracks the retry count per provider', async () => {
		fetchProviderModels.mockRejectedValue(new Error('503: busy'));
		const done = settingsStore.fetchModelsFor(provider).catch(() => {});
		await vi.advanceTimersByTimeAsync(1000);
		expect(settingsStore.modelFetchStatus(provider)).toMatchObject({
			fetching: true,
			attempt: 2
		});
		expect(settingsStore.modelFetchStatus(other)).toEqual({
			fetching: false,
			attempt: 0,
			failure: null
		});
		expect(settingsStore.isFetchingModels).toBe(true);
		await vi.advanceTimersByTimeAsync(10_000);
		await done;
		expect(settingsStore.modelFetchStatus(other).failure).toBeNull();
	});

	it('hides a recorded failure once the key or base URL changes', async () => {
		fetchProviderModels.mockRejectedValueOnce(new Error('401: bad key'));
		await settingsStore.fetchModelsFor(provider).catch(() => {});
		expect(settingsStore.modelFetchStatus(provider).failure?.message).toBe('401: bad key');

		expect(
			settingsStore.modelFetchStatus({ ...provider, apiKey: 'new-key' }).failure
		).toBeNull();
		expect(
			settingsStore.modelFetchStatus({ ...provider, baseURL: 'https://y.test/v1' }).failure
		).toBeNull();
		expect(
			settingsStore.modelFetchStatus({ ...provider, apiKey: ' k ' }).failure
		).not.toBeNull();
	});
});

describe('persona preferences', () => {
	const patch = mocks.patch;
	const keys = new Map<string, string>();
	const orb = 'cometline:default-model:orb';
	const souma = 'cometline:default-model:souma';
	const pair = { providerId: 'test:p', modelId: 'model:v2' };
	const legacy = 'test:p:model:v2';
	function profile() {
		const next = defaultSettings();
		next.app.personas = rosterWith([{ id: 'souma', name: 'Souma', job: 'synthetic' }]);
		next.providers = [
			{
				id: pair.providerId,
				name: 'Test',
				method: 'openai',
				enabled: true,
				baseURL: '',
				apiKey: '',
				models: ['first', pair.modelId],
				enabledModels: ['first', pair.modelId],
				selectedModel: 'first'
			}
		];
		next.defaultProviderId = pair.providerId;
		next.defaultModelId = 'first';
		return next;
	}
	beforeEach(() => {
		patch.mockReset();
		keys.clear();
		vi.stubGlobal('window', {});
		vi.stubGlobal('localStorage', {
			getItem: (key: string) => keys.get(key) ?? null,
			removeItem: (key: string) => keys.delete(key)
		});
		settingsStore.apply(profile());
	});
	afterEach(() => vi.unstubAllGlobals());

	it('imports every installed ID serially, retaining unresolved keys until a later match', async () => {
		keys.set(orb, 'missing:model');
		keys.set(souma, legacy);
		keys.set('cometline:default-model:uninstalled', legacy);
		const start = profile();
		const unresolved = profile();
		unresolved.app.personas.preferences = {
			orb: { modelImported: true, legacyModelId: 'missing:model' }
		};
		const saved = profile();
		saved.app.personas.preferences = {
			...unresolved.app.personas.preferences,
			souma: { defaultModel: pair, modelImported: true }
		};
		patch
			.mockResolvedValueOnce(unresolved.app.personas)
			.mockResolvedValueOnce(saved.app.personas);
		settingsStore.apply(start);
		expect(keys.has(souma)).toBe(true);
		await vi.waitFor(() => expect(keys.has(souma)).toBe(false));
		expect(patch.mock.calls).toEqual([
			['orb', { defaultModel: null }, { importKey: 'missing:model' }],
			['souma', { defaultModel: pair }, { importKey: legacy }]
		]);
		expect(keys.has(orb)).toBe(true);
		expect(modelStore.resolveDefault('souma')?.modelId).toBe(pair.modelId);
		expect(modelStore.resolveDefault('orb')?.modelId).toBe('first');
		settingsStore.apply(saved);
		expect(patch).toHaveBeenCalledTimes(2);
		saved.providers.push({
			...saved.providers[0],
			id: 'missing',
			models: ['model'],
			enabledModels: ['model']
		});
		const retry = structuredClone(saved);
		retry.app.personas.preferences = {
			...saved.app.personas.preferences,
			orb: { defaultModel: { providerId: 'missing', modelId: 'model' }, modelImported: true }
		};
		patch.mockResolvedValueOnce(retry.app.personas);
		settingsStore.apply(saved);
		await vi.waitFor(() => expect(keys.has(orb)).toBe(false));
		expect(modelStore.resolveDefault('orb')?.modelId).toBe('model');
	});

	it('ignores a stale import response after another window cleared the default', async () => {
		keys.set(orb, legacy);
		const start = profile();
		const old = profile();
		old.app.personas.preferences = { orb: { defaultModel: pair, modelImported: true } };
		patch.mockResolvedValueOnce(old.app.personas);
		settingsStore.apply(start);
		const cleared = profile();
		cleared.app.personas.preferences = { orb: { modelImported: true } };
		settingsStore.apply(cleared);
		await Promise.resolve();
		expect(patch).toHaveBeenCalledTimes(1);
		expect(modelStore.resolveDefault('orb')?.modelId).toBe('first');
		expect(keys.get(orb)).toBe(legacy);
	});

	it('keeps failed, unconfirmed and replaced sources and respects new-format defaults', async () => {
		keys.set(orb, legacy);
		patch
			.mockRejectedValueOnce(new Error('write failed'))
			.mockResolvedValueOnce(profile().app.personas);
		settingsStore.apply(profile());
		await vi.waitFor(() => expect(settingsStore.error).toBe('write failed'));
		expect(keys.get(orb)).toBe(legacy);
		settingsStore.apply(profile());
		await Promise.resolve();
		expect(keys.get(orb)).toBe(legacy);
		const start = profile();
		const saved = profile();
		saved.app.personas.preferences = { orb: { defaultModel: pair, modelImported: true } };
		patch.mockResolvedValueOnce(saved.app.personas);
		settingsStore.apply(start);
		keys.set(orb, 'changed');
		await Promise.resolve();
		expect(keys.get(orb)).toBe('changed');
		settingsStore.apply(saved);
		expect(patch).toHaveBeenCalledTimes(3);
	});

	it('passes field expectations to CometMind and propagates conflicts without optimistic changes', async () => {
		patch.mockRejectedValueOnce(new Error('conflict'));
		await expect(
			settingsStore.patchPersonaPreferences(
				'souma',
				{ defaultModel: pair, heroComposer: null },
				{ defaultModel: null }
			)
		).rejects.toThrow('conflict');
		expect(patch).toHaveBeenCalledWith(
			'souma',
			{ defaultModel: pair, heroComposer: null },
			{ expected: { defaultModel: null } }
		);
		expect(modelStore.resolveDefault('souma')?.modelId).toBe('first');
	});

	it('loads the roster from CometMind and keeps the open space on this client', async () => {
		vi.stubGlobal('localStorage', {
			getItem: (key: string) => keys.get(key) ?? null,
			setItem: (key: string, value: string) => keys.set(key, value)
		});
		mocks.listPersonas.mockResolvedValueOnce(rosterWith([{ id: 'nova' }]));
		await settingsStore.load();
		expect(settingsStore.settings.app.personas.members.map((p) => p.id)).toEqual([
			'orb',
			'nova'
		]);
		await expect(settingsStore.selectSpace('ghost')).rejects.toThrow('no longer exists');
		settingsStore.apply(await settingsStore.selectSpace('nova'));
		const stored = JSON.parse(keys.get('cometline-settings')!);
		expect(stored.app.personaId).toBe('nova');
		expect(stored.app).not.toHaveProperty('personas');

		mocks.listPersonas.mockResolvedValueOnce(rosterWith([]));
		await settingsStore.refreshPersonas();
		expect(settingsStore.settings.app.personaId).toBe('orb');
	});
});
