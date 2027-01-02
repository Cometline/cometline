// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { defaultSettings } from '#lib/features/settings/schema.js';
import { rosterWith, savedPersona } from '#lib/personas/roster.test-helper.js';
import { createSettingsPanelPersonaEditor } from '../../settings-panel-persona-editor.svelte';
import SettingsPanelPersonaSection from './SettingsPanelPersonaSection.svelte';

vi.mock('#lib/client/personas.js', () => ({
	getPersonaSoul: async () => 'sample soul',
	getPersonaAvatar: async () => 'data:image/png;base64,YQ==',
	listSoulHistories: async () => []
}));

function makeEditor(installPersona = vi.fn()) {
	return createSettingsPanelPersonaEditor({
		saveCustomPersona: vi.fn(),
		deleteCustomPersona: vi.fn(),
		installPersona
	});
}

describe('installed persona card', () => {
	it.each(['Minako', 'Souma'])('adds %s and shows a face on the installed card', async (name) => {
		const id = name.toLowerCase();
		const installPersona = vi
			.fn()
			.mockResolvedValue({ ok: true, persona: savedPersona({ id }) });
		const editor = makeEditor(installPersona);
		const { rerender } = render(SettingsPanelPersonaSection, {
			props: { app: defaultSettings().app, editor }
		});
		await fireEvent.click(screen.getByRole('button', { name: `Add ${name}` }));
		expect(installPersona).toHaveBeenCalledWith(id);
		const app = defaultSettings().app;
		app.personas = rosterWith([{ id }]);
		await rerender({ app, editor });
		const card = await screen.findByRole('button', { name });
		expect(screen.queryByRole('radio')).toBeNull();
		expect(screen.queryByText('No job set')).toBeNull();
		expect(card.querySelector('svg.face')).toBeTruthy();
		expect(screen.queryByRole('button', { name: `Add ${name}` })).toBeNull();
	});
	it('shows the name without the stored job', () => {
		const app = defaultSettings().app;
		app.personas = rosterWith([
			{ id: 'minako', name: 'Minako', avatarRevision: 'r1', job: 'Cometline repo work' }
		]);
		render(SettingsPanelPersonaSection, { props: { app, editor: makeEditor() } });
		expect(screen.getByRole('button', { name: 'Minako' })).toBeTruthy();
		expect(screen.queryByText('Cometline repo work')).toBeNull();
	});

	it('shows one Orb card when an orb override is stored', () => {
		const app = defaultSettings().app;
		app.personas = rosterWith([
			{ id: 'orb', name: 'Orb', avatarToken: 'f:pebble:curious:cobalt' }
		]);
		render(SettingsPanelPersonaSection, { props: { app, editor: makeEditor() } });
		expect(screen.getAllByRole('button', { name: 'Orb' })).toHaveLength(1);
		expect(screen.queryByRole('button', { name: 'Delete Orb' })).toBeNull();
	});

	it('offers reset for Orb and delete for every other member', async () => {
		const app = defaultSettings().app;
		const nova = { id: 'nova', name: 'Nova' };
		app.personas = rosterWith([nova]);
		const editor = makeEditor();
		const openBuiltin = vi.spyOn(editor, 'openBuiltinPersonaEditor');
		const openSaved = vi.spyOn(editor, 'openPersonaEditorForEdit');
		const { container } = render(SettingsPanelPersonaSection, { props: { app, editor } });
		expect(openBuiltin).toHaveBeenCalledWith(
			'orb',
			'Orb',
			expect.objectContaining({ id: 'orb' })
		);
		const actions = [...container.querySelectorAll('.persona-action-delete')].map((button) =>
			button.getAttribute('aria-label')
		);
		expect(actions).toEqual(['Reset Orb', 'Delete Nova']);
		await fireEvent.click(screen.getByRole('button', { name: 'Nova' }));
		expect(openSaved).toHaveBeenCalledWith(expect.objectContaining(nova));
	});
});
