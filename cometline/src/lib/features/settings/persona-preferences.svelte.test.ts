// @vitest-environment jsdom
import { rosterWith, savedPersona } from '#lib/personas/roster.test-helper.js';
import { notifyPersonasChanged } from '#lib/personas/changes.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { modelStore } from '#lib/stores/model.svelte.js';
import { HERO_COMPOSER_PRESET_ROSE as rose } from '#lib/hero-composer-appearance.js';
import { defaultSettings } from './schema';
import { createSettingsPanelPersonaEditor } from './settings-panel-persona-editor.svelte';
import Dialogs from './components/settings-panel/SettingsPanelPersonaDialogs.svelte';
import Section from './components/settings-panel/SettingsPanelPersonaSection.svelte';
import Footer from './components/settings-panel/SettingsPanelFooter.svelte';
import Nav from './components/settings-panel/SettingsPanelNav.svelte';

const api = vi.hoisted(() => ({ getPersonaSoul: vi.fn(), listSoulHistories: vi.fn() }));
vi.mock('#lib/client/personas.js', () => api);

const souma = savedPersona({
	id: 'souma',
	name: 'Souma',
	job: 'first',
	avatarToken: 'f:cloud:curious:berry',
	createdAt: 1
});
const first = { providerId: 'provider', modelId: 'family:one' };
const next = { ...first, modelId: 'family:two' };
function setup() {
	const settings = defaultSettings();
	const app = $state(settings.app);
	app.personaId = 'orb';
	app.personas = rosterWith([souma]);
	modelStore.setProviders(
		[
			{
				...settings.providers[0]!,
				id: 'provider',
				name: 'Provider',
				enabled: true,
				enabledModels: [first.modelId, next.modelId]
			}
		],
		first.providerId,
		first.modelId
	);
	const patchPersonaPreferences = vi.fn().mockResolvedValue(undefined);
	const saveCustomPersona = vi.fn().mockResolvedValue({ ok: true, persona: souma });
	api.getPersonaSoul.mockResolvedValue('test soul');
	api.listSoulHistories.mockResolvedValue([]);
	const editor = createSettingsPanelPersonaEditor({
		getApp: () => app,
		patchPersonaPreferences,
		saveCustomPersona,
		deleteCustomPersona: vi.fn()
	});
	return { app, editor, patchPersonaPreferences, saveCustomPersona };
}
afterEach(() => {
	vi.unstubAllGlobals();
	modelStore.setProviders([]);
});
describe('persona preferences', () => {
	it('navigates independently and shows the active persona without model details', async () => {
		const { app, editor } = setup();
		const onSelect = vi.fn();
		render(Nav, {
			props: { activeSection: 'app', navSectionDirty: () => false, onSelect }
		});
		await fireEvent.click(screen.getByRole('button', { name: 'Personas' }));
		expect(onSelect).toHaveBeenCalledWith('personas');
		app.personas = rosterWith([souma, { ...souma, id: 'orb', name: 'Orb', job: '' }]);
		app.personas.preferences = { souma: { defaultModel: first } };
		render(Section, { props: { app, editor } });
		const orb = screen.getByRole('button', { name: 'Orb' });
		expect(orb).not.toHaveTextContent(/Active|No job set|Global default|Override|Provider/);
		const card = screen.getByRole('button', { name: 'Souma' });
		expect(card).not.toHaveTextContent(/Override|Provider|family:one/);
		await fireEvent.click(screen.getByRole('button', { name: 'Orb' }));
		expect(editor.personaEditorJob).toBe('');
	});
	it('edits another persona through the model select and glow controls without touching the profile', async () => {
		const { app, editor, patchPersonaPreferences, saveCustomPersona } = setup();
		await editor.openPersonaEditorForEdit(souma);
		render(Dialogs, { props: { editor } });
		await fireEvent.change(screen.getByRole('combobox', { name: 'Default model' }), {
			target: { value: 'provider:family:two' }
		});
		await fireEvent.click(screen.getByRole('button', { name: 'Rose' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Save persona' }));
		expect(patchPersonaPreferences).toHaveBeenCalledWith(
			'souma',
			{ defaultModel: next, heroComposer: rose },
			{ defaultModel: null, heroComposer: null }
		);
		expect(saveCustomPersona).not.toHaveBeenCalled();
		expect(app.personaId).toBe('orb');
	});
	it('saves the Discord form as a persona preference', async () => {
		const { editor, patchPersonaPreferences, saveCustomPersona } = setup();
		await editor.openPersonaEditorForEdit(souma);
		render(Dialogs, { props: { editor, showSave: false } });
		render(Footer, {
			props: {
				status: '',
				hasPendingChanges: false,
				modelsSectionWarning: '',
				saveDisabled: false,
				onDiscard: vi.fn(),
				onSave: vi.fn(),
				personaSave: { busy: false, save: () => void editor.submitPersonaEditor() }
			}
		});
		await fireEvent.click(screen.getByRole('tab', { name: 'Agent' }));
		const gateway = screen.getByRole('switch', { name: 'Run Discord gateway' });
		await fireEvent.click(gateway);
		await fireEvent.click(gateway);
		expect(editor.preferences.dirty).toBe(false);
		await fireEvent.click(gateway);
		await fireEvent.input(screen.getByLabelText('Bot Token'), {
			target: { value: ' secret ' }
		});
		await fireEvent.change(screen.getByRole('combobox', { name: 'Default provider' }), {
			target: { value: 'provider' }
		});
		await fireEvent.change(screen.getByRole('combobox', { name: 'Default model' }), {
			target: { value: next.modelId }
		});
		const users = screen.getByLabelText('Allowed user IDs');
		await fireEvent.input(users, { target: { value: '123\n' } });
		expect(users).toHaveValue('123\n');
		await fireEvent.input(screen.getByLabelText('Allowed channel IDs'), {
			target: { value: '456, 789' }
		});
		await fireEvent.click(
			screen.getByRole('switch', { name: 'Require @mention in server channels' })
		);
		await fireEvent.click(screen.getByRole('button', { name: 'Save persona' }));
		expect(patchPersonaPreferences).toHaveBeenCalledWith(
			'souma',
			{
				discord: {
					enabled: true,
					botToken: 'secret',
					botTokenEnv: '',
					...next,
					allowedUsers: ['123'],
					allowedChannels: ['456', '789'],
					requireMention: false,
					workspacePath: ''
				}
			},
			{ discord: null }
		);
		expect(saveCustomPersona).not.toHaveBeenCalled();
	});
	it('cancels locally and clears overrides explicitly, without creating an Orb row', async () => {
		const { app, editor, patchPersonaPreferences, saveCustomPersona } = setup();
		app.personas.preferences = { orb: { defaultModel: first, heroComposer: rose } };
		await editor.openBuiltinPersonaEditor('orb', 'Orb');
		editor.preferences.setModel(next);
		editor.personaEditorJob = 'cancelled';
		editor.closePersonaEditor();
		await editor.openBuiltinPersonaEditor('orb', 'Orb');
		expect(editor.preferences.values.defaultModel).toEqual(first);
		render(Dialogs, { props: { editor } });
		await fireEvent.change(screen.getByRole('combobox'), { target: { value: '' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Reset defaults' }));
		await editor.submitPersonaEditor();
		expect(patchPersonaPreferences).toHaveBeenCalledWith(
			'orb',
			{ defaultModel: null, heroComposer: null },
			{ defaultModel: first, heroComposer: rose }
		);
		expect(saveCustomPersona).not.toHaveBeenCalled();
	});
	it('keeps dirty model through broadcasts, refreshes clean job and glow, confirms before retry', async () => {
		const { app, editor, patchPersonaPreferences } = setup();
		const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
		vi.stubGlobal('confirm', confirm);
		await editor.openPersonaEditorForEdit(souma);
		editor.preferences.setModel(next);
		app.personas.preferences = { souma: { defaultModel: first, heroComposer: rose } };
		app.personas = rosterWith([{ ...souma, job: 'second' }], app.personas.preferences);
		expect(editor.personaEditorJob).toBe('second');
		expect(editor.preferences.glow).toEqual(rose);
		expect(editor.preferences.values.defaultModel).toEqual(next);
		const conflict = new Error('Persona preferences changed.');
		patchPersonaPreferences.mockRejectedValueOnce(conflict).mockRejectedValueOnce(conflict);
		await editor.submitPersonaEditor();
		expect(editor.personaEditorOpen).toBe(true);
		expect(patchPersonaPreferences).toHaveBeenCalledWith(
			'souma',
			{ defaultModel: next },
			{ defaultModel: null }
		);
		await editor.submitPersonaEditor();
		expect(patchPersonaPreferences).toHaveBeenLastCalledWith('souma', { defaultModel: next });
		expect(editor.personaEditorOpen).toBe(false);
	});
	it('omits clean job and avatar on unrelated SOUL saves after a broadcast', async () => {
		const { app, editor, saveCustomPersona } = setup();
		await editor.openPersonaEditorForEdit(souma);
		app.personas = rosterWith(
			[{ ...souma, job: 'second', name: 'New name' }],
			app.personas.preferences
		);
		editor.personaEditorSoul = 'new soul';
		await editor.submitPersonaEditor();
		expect(saveCustomPersona).toHaveBeenCalledWith({
			id: 'souma',
			requireExisting: true,
			name: 'New name',
			soulMarkdown: 'new soul'
		});
	});
	it('sends a deliberate clear and retries a job conflict only with confirmation', async () => {
		const { app, editor, saveCustomPersona } = setup();
		await editor.openPersonaEditorForEdit(souma);
		editor.personaEditorJob = '';
		app.personas = rosterWith([{ ...souma, job: 'second' }], app.personas.preferences);
		expect(editor.personaEditorJob).toBe('');
		const conflict = { ok: false, error: 'Persona job changed.' };
		saveCustomPersona.mockResolvedValueOnce(conflict).mockResolvedValueOnce(conflict);
		vi.stubGlobal('confirm', vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true));
		await editor.submitPersonaEditor();
		expect(saveCustomPersona).toHaveBeenCalledTimes(1);
		expect(editor.personaEditorOpen).toBe(true);
		expect(saveCustomPersona.mock.calls[0]![0]).toMatchObject({
			expectedJob: 'first',
			job: '',
			requireExisting: true
		});
		await editor.submitPersonaEditor();
		expect(saveCustomPersona).toHaveBeenCalledTimes(3);
		expect(saveCustomPersona.mock.calls[2]![0]).not.toHaveProperty('expectedJob');
		expect(saveCustomPersona.mock.calls[2]![0]).toHaveProperty('job', '');
	});
	it('refuses an edit after removal', async () => {
		const { app, editor, saveCustomPersona, patchPersonaPreferences } = setup();
		await editor.openPersonaEditorForEdit(souma);
		editor.personaEditorJob = 'draft';
		editor.preferences.setModel(next);
		app.personas = rosterWith([], app.personas.preferences);
		await editor.submitPersonaEditor();
		expect(editor.personaEditorError).toContain('removed');
		expect(saveCustomPersona).not.toHaveBeenCalled();
		expect(patchPersonaPreferences).not.toHaveBeenCalled();
	});
	it('updates untouched profile fields on broadcast and guards dirty fields', async () => {
		const { app, editor } = setup();
		await editor.openPersonaEditorForEdit(souma);
		let soul = 'new soul';
		api.getPersonaSoul.mockImplementation(async () => soul);
		const stop = editor.watchExternalChanges();
		app.personas = rosterWith(
			[{ ...souma, avatarToken: 'f:pebble:curious:cobalt' }],
			app.personas.preferences
		);
		notifyPersonasChanged();
		await waitFor(() => expect(editor.personaEditorSoul).toBe('new soul'));
		expect(editor.personaEditorAvatarToken).toContain('pebble');
		editor.personaEditorSoul = 'draft';
		editor.personaEditorAvatarToken = 'f:cloud:curious:berry';
		app.personas = rosterWith(
			[{ ...souma, avatarToken: 'f:circle:curious:cobalt' }],
			app.personas.preferences
		);
		soul = 'third';
		notifyPersonasChanged();
		await waitFor(() => expect(editor.personaEditorSoulStale).toBe(true));
		stop();
		expect(editor.personaEditorSoul).toBe('draft');
		expect(editor.personaEditorAvatarToken).toContain('cloud');
	});
	it('retries a failed patch by the assigned id without creating another profile', async () => {
		const { app, editor, saveCustomPersona, patchPersonaPreferences } = setup();
		const created = { ...souma, id: 'assigned', name: 'New' };
		saveCustomPersona.mockImplementation(async () => {
			app.personas = rosterWith([souma, created], app.personas.preferences);
			return { ok: true, persona: created };
		});
		patchPersonaPreferences.mockRejectedValueOnce(new Error('Unable to save'));
		editor.openPersonaEditorForCreate();
		editor.personaEditorName = 'New';
		editor.personaEditorSoul = 'new soul';
		editor.preferences.setModel(next);
		await editor.submitPersonaEditor();
		expect(editor.personaEditorError).toBe('Unable to save');
		expect(editor.personaEditorOpen).toBe(true);
		await editor.submitPersonaEditor();
		expect(editor.personaEditorOpen).toBe(false);
		expect(saveCustomPersona).toHaveBeenCalledTimes(1);
		expect(patchPersonaPreferences).toHaveBeenLastCalledWith(
			'assigned',
			{ defaultModel: next },
			{ defaultModel: null }
		);
		expect(app.personaId).toBe('orb');
	});
});
