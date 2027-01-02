// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { defaultSettings } from '#lib/features/settings/schema.js';
import { createSettingsPanelPersonaEditor } from '../../settings-panel-persona-editor.svelte';
import SettingsPanelPersonaSection from './SettingsPanelPersonaSection.svelte';

describe('installed persona card', () => {
	it.each(['Minako', 'Souma'])(
		'adds %s from its SOUL and shows a face on the installed card',
		async (name) => {
			const id = name.toLowerCase();
			const readBuiltinSoul = vi.fn().mockResolvedValue({ ok: true, content: 'sample soul' });
			const saveCustomPersona = vi.fn().mockResolvedValue({ ok: true });
			const listCustomPersonas = vi.fn(() => [saveCustomPersona.mock.calls[0]![0]]);
			vi.stubGlobal('electronAPI', { readBuiltinSoul, listCustomPersonas });
			try {
				const editor = createSettingsPanelPersonaEditor({
					saveCustomPersona,
					deleteCustomPersona: vi.fn()
				});
				const { rerender } = render(SettingsPanelPersonaSection, {
					props: { app: defaultSettings().app, editor }
				});
				await fireEvent.click(screen.getByRole('button', { name: `Add ${name}` }));
				const app = defaultSettings().app;
				app.personas.custom = listCustomPersonas();
				await rerender({ app, editor });
				const card = await screen.findByRole('button', { name });
				expect(screen.queryByRole('radio')).toBeNull();
				expect(screen.queryByText('No job set')).toBeNull();
				expect(readBuiltinSoul).toHaveBeenCalledWith(id);
				expect(saveCustomPersona).toHaveBeenCalledWith(
					expect.objectContaining({
						id,
						avatarToken: `f:${id}:cobalt`,
						soulMarkdown: 'sample soul'
					})
				);
				expect(card.querySelector('svg.face')).toBeTruthy();
				expect(screen.queryByRole('button', { name: `Add ${name}` })).toBeNull();
			} finally {
				vi.unstubAllGlobals();
			}
		}
	);
	it('shows the stored job under the name', () => {
		const app = defaultSettings().app;
		app.personas.custom = [
			{
				id: 'minako',
				name: 'Minako',
				avatarPath: '/tmp/minako/avatar.png',
				avatarToken: '',
				job: 'Cometline repo work',
				soulPath: '/tmp/minako/SOUL.md',
				createdAt: 1
			}
		];
		const editor = createSettingsPanelPersonaEditor({
			saveCustomPersona: vi.fn(),
			deleteCustomPersona: vi.fn()
		});
		render(SettingsPanelPersonaSection, {
			props: { app, editor }
		});
		expect(screen.getByRole('button', { name: 'Minako' })).toBeTruthy();
		expect(screen.queryByText('Cometline repo work')).toBeNull();
	});

	it('shows one Orb card when an orb override is stored in custom personas', () => {
		const app = defaultSettings().app;
		app.personas.custom = [
			{
				id: 'orb',
				name: 'Orb',
				avatarPath: '',
				avatarToken: 'f:pebble:curious:cobalt',
				job: 'Keeps the roster',
				soulPath: '/tmp/orb/SOUL.md',
				createdAt: 1
			}
		];
		const editor = createSettingsPanelPersonaEditor({
			saveCustomPersona: vi.fn(),
			deleteCustomPersona: vi.fn()
		});
		render(SettingsPanelPersonaSection, {
			props: { app, editor }
		});
		expect(screen.getAllByRole('button', { name: 'Orb' })).toHaveLength(1);
		expect(screen.queryByRole('button', { name: 'Delete Orb' })).toBeNull();
	});

	it('offers reset for Orb and delete for every other member', async () => {
		const app = defaultSettings().app;
		const nova = {
			id: 'nova',
			name: 'Nova',
			avatarPath: '',
			avatarToken: '',
			soulPath: '/tmp/nova/SOUL.md',
			createdAt: 1
		};
		app.personas.custom = [nova];
		const editor = createSettingsPanelPersonaEditor({
			saveCustomPersona: vi.fn(),
			deleteCustomPersona: vi.fn()
		});
		const openBuiltin = vi.spyOn(editor, 'openBuiltinPersonaEditor');
		const openSaved = vi.spyOn(editor, 'openPersonaEditorForEdit');
		const { container } = render(SettingsPanelPersonaSection, { props: { app, editor } });
		expect(openBuiltin).toHaveBeenCalledWith('orb', 'Orb', undefined);
		const actions = [...container.querySelectorAll('.persona-action-delete')].map((button) =>
			button.getAttribute('aria-label')
		);
		expect(actions).toEqual(['Reset Orb', 'Delete Nova']);
		await fireEvent.click(screen.getByRole('button', { name: 'Nova' }));
		expect(openSaved).toHaveBeenCalledWith(nova);
	});
});
