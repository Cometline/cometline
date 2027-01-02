// @vitest-environment jsdom
import { rosterWith } from '#lib/personas/roster.test-helper.js';
import { cleanup, fireEvent, render } from '@testing-library/svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { foreground } from '#lib/stores/foreground.svelte.js';
import { modelStore } from '#lib/stores/model.svelte.js';
import { settingsStore } from '#lib/stores/settings.svelte.js';
import { defaultSettings } from '#lib/features/settings/schema.js';
import ModelPicker from './ModelPicker.svelte';

const patch = vi.hoisted(() => vi.fn());
vi.mock('#lib/client/personas.js', () => ({ patchPersonaPreferences: patch }));
function load(enabledModels = ['first', 'second']) {
	settingsStore.apply({
		...settingsStore.settings,
		providers: [
			{
				id: 'provider',
				name: 'Provider',
				method: 'openai',
				enabled: true,
				baseURL: '',
				apiKey: '',
				models: ['first', 'second'],
				enabledModels,
				selectedModel: 'first'
			}
		],
		defaultProviderId: 'provider',
		defaultModelId: 'first'
	});
}

beforeEach(() => {
	patch
		.mockReset()
		.mockImplementation(async (id, changes) =>
			rosterWith([], { [id]: changes.defaultModel ? changes : { modelImported: true } })
		);
	const settings = defaultSettings();
	settings.app.personas = rosterWith([]);
	settingsStore.apply(settings);
	load();
	modelStore.selectDefault();
});

afterEach(() => {
	cleanup();
	foreground.id = 'orb';
	vi.unstubAllGlobals();
});

it('keeps regular composer selection separate from the saved bot default', async () => {
	const onModelChange = vi.fn();
	const view = render(ModelPicker, { onModelChange });
	await fireEvent.click(view.getByLabelText('Select model'));
	await fireEvent.click(view.getByText('SECOND'));
	expect(onModelChange).toHaveBeenCalledWith(modelStore.options[1]);
	expect(modelStore.selected?.modelId).toBe('second');
	expect(modelStore.personaDefault).toBeNull();
	expect(patch).not.toHaveBeenCalled();
	view.unmount();
	const picker = render(ModelPicker, { onModelChange });
	await fireEvent.click(picker.getByLabelText('Select model'));
	await fireEvent.click(picker.getByLabelText('Set FIRST as default for this bot'));
	expect(patch).toHaveBeenCalledWith(
		'orb',
		{ defaultModel: { providerId: 'provider', modelId: 'first' } },
		{ expected: { defaultModel: null } }
	);
	expect(onModelChange).toHaveBeenCalledTimes(1);
	expect(modelStore.selected?.modelId).toBe('second');
	expect(modelStore.personaDefault?.modelId).toBe('first');
	picker.unmount();
	const reset = render(ModelPicker, { onModelChange });
	await fireEvent.click(reset.getByLabelText('Select model'));
	await fireEvent.click(reset.getByLabelText('Use app default'));
	expect(patch).toHaveBeenLastCalledWith(
		'orb',
		{ defaultModel: null },
		{ expected: { defaultModel: { providerId: 'provider', modelId: 'first' } } }
	);
	expect(modelStore.personaDefault).toBeNull();
	expect(modelStore.selected?.modelId).toBe('second');
	expect(onModelChange).toHaveBeenCalledTimes(1);
});

it('opens on avatar hover without taking focus, scopes the default and falls back if disabled', async () => {
	const { getByLabelText, findByText } = render(ModelPicker, { avatar: true });
	const trigger = getByLabelText('Choose default model for this bot');
	const original = HTMLElement.prototype.showPopover;
	HTMLElement.prototype.showPopover = vi.fn();
	try {
		await fireEvent.pointerEnter(trigger.parentElement!);
		const second = await findByText('SECOND');
		expect(document.activeElement).toBe(document.body);
		await fireEvent.click(second);
	} finally {
		HTMLElement.prototype.showPopover = original;
	}
	expect(modelStore.selected?.modelId).toBe('second');
	foreground.id = 'souma';
	expect(modelStore.selected?.modelId).toBe('first');
	foreground.id = 'orb';
	load(['first']);
	expect(modelStore.selected?.modelId).toBe('first');
	load();
	expect(modelStore.selected?.modelId).toBe('second');
	await settingsStore.patchPersonaPreferences('orb', { defaultModel: null });
	expect(modelStore.selected?.modelId).toBe('first');
});
