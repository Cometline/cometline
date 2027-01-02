// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { switchSpace } from '#lib/actions/switch-space.js';
import { defaultSettings } from '#lib/features/settings/schema.js';
import { settingsStore } from '#lib/stores/settings.svelte.js';
import { shellStore } from '#lib/stores/shell.svelte.js';
import { rosterWith, savedPersona, type SavedRow } from '#lib/personas/roster.test-helper.js';
import type { PersonaSavePayload } from '#lib/client/personas.js';
import type { ProviderSettings } from '#lib/types.js';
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

const api = vi.hoisted(() => ({
	getPersonaSoul: vi.fn(),
	savePersona: vi.fn(),
	deletePersona: vi.fn(),
	fetchProviderModels: vi.fn()
}));
vi.mock('#lib/client/personas.js', async (importOriginal) => ({
	...(await importOriginal<object>()),
	getPersonaSoul: api.getPersonaSoul,
	savePersona: api.savePersona,
	deletePersona: api.deletePersona
}));
vi.mock('#lib/client/settings.js', async (importOriginal) => ({
	...(await importOriginal<object>()),
	fetchProviderModels: api.fetchProviderModels
}));

const starter = (id: string, name: string): SavedRow => ({ id, name });

let stored: ProviderSettings;
let rows: SavedRow[] = [];
const setRows = (next: SavedRow[]) => {
	rows = next;
	stored = { ...stored, app: { ...stored.app, personas: rosterWith(rows) } };
};

function install(initial: SavedRow[], hasCompletedSetup = false, apiKey = '') {
	stored = defaultSettings();
	stored.app.hasCompletedSetup = hasCompletedSetup;
	for (const p of stored.providers) if (p.id === 'openai') p.apiKey = apiKey;
	setRows(initial);
	settingsStore.apply(stored);
	api.getPersonaSoul.mockReset().mockResolvedValue('soul');
	api.fetchProviderModels
		.mockReset()
		.mockResolvedValue(['gpt-a', 'gpt-b', 'text-embedding-3-small']);
	api.savePersona.mockReset().mockImplementation(async (payload: PersonaSavePayload) => {
		const row = { id: payload.id!, name: payload.name, job: payload.job };
		setRows(
			rows.some((r) => r.id === row.id)
				? rows.map((r) => (r.id === row.id ? row : r))
				: [...rows, row]
		);
		return savedPersona(row);
	});
	api.deletePersona.mockReset().mockImplementation(async (id: string) => {
		setRows(rows.filter((r) => r.id !== id));
	});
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
	vi.spyOn(settingsStore, 'refreshPersonas').mockImplementation(async () => {
		settingsStore.apply(stored);
	});
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	vi.mocked(switchSpace).mockClear();
});

describe('SetupWizard', () => {
	it('waits for the roster before offering the team', async () => {
		settingsStore.apply(defaultSettings());
		let arrive = () => {};
		vi.mocked(settingsStore.refreshPersonas).mockImplementationOnce(
			() => new Promise<void>((resolve) => (arrive = resolve))
		);
		render(SetupWizard);
		expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
		install([starter('minako', 'Minako')]);
		arrive();
		expect(await screen.findByRole('switch', { name: 'Keep Minako on the team' })).toBeTruthy();
		await click('Next');
		expect(screen.getByRole('dialog', { name: 'Choose your providers' })).toBeTruthy();
	});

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

		expect(api.savePersona).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ id: 'minako', job: 'Writing', requireExisting: true })
		);
		expect(api.deletePersona).toHaveBeenCalledExactlyOnceWith('souma');
		const [saved, options] = vi.mocked(settingsStore.save).mock.calls[0]!;
		expect(saved.defaultModelId).toBe('gpt-b');
		expect(saved.providers.find((p) => p.id === 'openai')?.enabledModels).toEqual([
			'gpt-a',
			'gpt-b',
			'text-embedding-3-small'
		]);
		expect(options?.base).toBeDefined();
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
		expect(api.savePersona).not.toHaveBeenCalled();
	});

	it('installs a persona added on a later run', async () => {
		install([starter('minako', 'Minako')], true, '__REDACTED__');
		render(SetupWizard);
		await fireEvent.click(screen.getByRole('switch', { name: 'Keep Souma on the team' }));
		await click('Next');
		await click('Next');
		const key = screen.getByPlaceholderText<HTMLInputElement>('Saved. Type to replace.');
		expect(key.value).toBe('');
		await click('Next');
		await fireEvent.click(await screen.findByRole('button', { name: /gpt-a/ }));
		expect(api.fetchProviderModels).toHaveBeenCalledWith(
			expect.objectContaining({ apiKey: '__REDACTED__' })
		);
		await click('Next');
		await screen.findByLabelText('Embedding model');
		await click('Skip for now');
		await click('Save & connect');
		await waitFor(() =>
			expect(api.savePersona).toHaveBeenCalledExactlyOnceWith(
				expect.objectContaining({ id: 'souma', installOnly: true, soulMarkdown: 'soul' })
			)
		);
	});

	it('keeps custom personas on the team', () => {
		install([starter('nova', 'Nova')]);
		render(SetupWizard);
		expect(screen.queryByRole('switch', { name: 'Keep Nova on the team' })).toBeNull();
	});
});
