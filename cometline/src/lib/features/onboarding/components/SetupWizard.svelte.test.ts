// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { switchSpace } from '#lib/actions/switch-space.js';
import { defaultSettings } from '#lib/features/settings/schema.js';
import { settingsStore } from '#lib/stores/settings.svelte.js';
import { shellStore } from '#lib/stores/shell.svelte.js';
import type { CustomPersona, ProviderSettings } from '#lib/types.js';
import SetupWizard from './SetupWizard.svelte';

vi.mock('#lib/client/cometmind.js', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/client/cometmind.js')>();
	return {
		...actual,
		getMemorySettings: vi.fn(async () => actual.defaultMemorySettings()),
		lookupModelCatalog: vi.fn(async () => []),
		listAllSessions: vi.fn(async () => ({ sessions: [] }))
	};
});
vi.mock('#lib/actions/switch-space.js', () => ({ switchSpace: vi.fn(async () => true) }));
vi.mock('#lib/stores/runtime.svelte.js', () => ({
	connectionState: { status: 'ready', reconnect: vi.fn() }
}));

const starter = (id: string, name: string): CustomPersona => ({
	id,
	name,
	avatarPath: '',
	avatarToken: `f:${id}:cobalt`,
	job: '',
	soulPath: `/personas/${id}/SOUL.md`,
	createdAt: 1
});

let stored: ProviderSettings;
const setRows = (custom: CustomPersona[]) => {
	stored = { ...stored, app: { ...stored.app, personas: { custom } } };
};

function install(custom: CustomPersona[], hasCompletedSetup = false) {
	stored = defaultSettings();
	stored.app.hasCompletedSetup = hasCompletedSetup;
	setRows(custom);
	settingsStore.apply(stored);
	const api = {
		getProviderSettings: async () => stored,
		readBuiltinSoul: async () => ({ ok: true, content: 'soul' }),
		fetchProviderModels: vi.fn(async () => ({
			models: ['gpt-a', 'gpt-b', 'text-embedding-3-small']
		})),
		saveCustomPersona: vi.fn(async (payload: Partial<CustomPersona>) => {
			const rows = stored.app.personas.custom;
			const old = rows.find((row) => row.id === payload.id);
			const persona = { ...(old ?? starter(payload.id!, payload.name!)), job: payload.job };
			setRows(old ? rows.map((row) => (row === old ? persona : row)) : [...rows, persona]);
			return { ok: true, persona };
		}),
		deleteCustomPersona: vi.fn(async (id: string) => {
			setRows(stored.app.personas.custom.filter((row) => row.id !== id));
			return { ok: true };
		})
	};
	vi.stubGlobal('electronAPI', api);
	return api;
}

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
	shellStore.openSetup();
	vi.spyOn(settingsStore, 'save').mockImplementation(async (draft) => {
		stored = { ...draft, app: stored.app };
		settingsStore.apply(stored);
		return { settings: stored, action: 'restart' };
	});
	vi.spyOn(settingsStore, 'savePreferences').mockResolvedValue();
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	vi.mocked(switchSpace).mockClear();
});

describe('SetupWizard', () => {
	it('sets up a team, a provider, models, and memory', async () => {
		const api = install([starter('minako', 'Minako'), starter('souma', 'Souma')]);
		render(SetupWizard);
		expect(screen.getByRole('dialog', { name: 'Meet your team' })).toBeTruthy();

		await click('Start with Minako');
		await fireEvent.input(screen.getByLabelText("Minako's job (optional)"), {
			target: { value: 'Writing' }
		});
		await fireEvent.click(screen.getByRole('switch', { name: 'Keep Souma on the team' }));
		await click('Next');

		await click('Next');
		expect(screen.getByRole('dialog', { name: 'Connect your accounts' })).toBeTruthy();
		expect(screen.getByText('Connect OpenAI to continue.')).toBeTruthy();
		await fireEvent.input(screen.getByPlaceholderText('Paste your API key'), {
			target: { value: 'sk-test' }
		});
		await click('Next');

		await fireEvent.click(await screen.findByRole('button', { name: /gpt-a/ }));
		expect(api.fetchProviderModels).toHaveBeenCalledOnce();
		expect(screen.queryByRole('button', { name: /embedding/ })).toBeNull();
		await click(/gpt-b/);
		await fireEvent.change(screen.getByLabelText(/Default model/), {
			target: { value: 'openai:gpt-b' }
		});
		await click('Next');

		await fireEvent.change(await screen.findByLabelText('Embedding model'), {
			target: { value: 'openai:text-embedding-3-small' }
		});
		await click('Next');

		expect(screen.getByText('OpenAI · gpt-b')).toBeTruthy();
		await click('Save & connect');
		await screen.findByRole('button', { name: 'Start chatting with Minako' });

		expect(api.saveCustomPersona).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ id: 'minako', job: 'Writing', requireExisting: true })
		);
		expect(api.deleteCustomPersona).toHaveBeenCalledExactlyOnceWith('souma');
		const [saved, options] = vi.mocked(settingsStore.save).mock.calls[0]!;
		expect(saved.defaultModelId).toBe('gpt-b');
		expect(saved.providers.find((p) => p.id === 'openai')?.enabledModels).toEqual([
			'gpt-a',
			'gpt-b',
			'text-embedding-3-small'
		]);
		expect(options?.memory?.embedding.model).toBe('text-embedding-3-small');
		expect(switchSpace).toHaveBeenCalledWith('minako');
		expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();

		await click('Start chatting with Minako');
		expect(shellStore.setupOpen).toBe(false);
		expect(settingsStore.savePreferences).toHaveBeenCalledExactlyOnceWith({
			hasCompletedSetup: true
		});
	});

	it('only offers to add personas when setup runs again', () => {
		install([starter('minako', 'Minako')], true);
		render(SetupWizard);
		expect(screen.queryByRole('switch', { name: 'Keep Minako on the team' })).toBeNull();
		expect(screen.getByRole('switch', { name: 'Keep Souma on the team' })).toHaveAttribute(
			'aria-checked',
			'false'
		);
	});

	it('keeps the chosen persona when setup is skipped', async () => {
		const api = install([starter('minako', 'Minako')]);
		render(SetupWizard);
		await click('Start with Minako');
		await click('Skip setup');
		await waitFor(() => expect(switchSpace).toHaveBeenCalledWith('minako'));
		expect(settingsStore.savePreferences).toHaveBeenCalledWith({
			hasDismissedSetupWizard: true
		});
		expect(api.saveCustomPersona).not.toHaveBeenCalled();
	});

	it('works without the desktop app', async () => {
		settingsStore.apply(defaultSettings());
		render(SetupWizard);
		expect(screen.queryByRole('switch')).toBeNull();
		await click('Next');
		expect(screen.getByRole('dialog', { name: 'Choose your providers' })).toBeTruthy();
	});
});
