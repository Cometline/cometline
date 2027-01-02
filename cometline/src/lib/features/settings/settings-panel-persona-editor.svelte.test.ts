// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { createSettingsPanelPersonaEditor } from './settings-panel-persona-editor.svelte';
import Dialogs from './components/settings-panel/SettingsPanelPersonaDialogs.svelte';
import { resolveAvatarToken } from '#lib/personas/face-token.js';

import * as cometmind from '#lib/client/cometmind.js';

const ren = {
	id: 'souma',
	name: 'Ren',
	avatarPath: '',
	avatarToken: 'f:circle:curious:berry',
	soulPath: '/soul',
	createdAt: 1
};

function setup() {
	const saveCustomPersona = vi.fn().mockResolvedValue({ ok: true, persona: ren });
	const deleteCustomPersona = vi.fn().mockResolvedValue({ ok: true });
	const editor = createSettingsPanelPersonaEditor({ saveCustomPersona, deleteCustomPersona });
	vi.stubGlobal('electronAPI', {
		listCustomPersonas: async () => [ren],
		readBuiltinSoul: async () => ({ ok: true, content: 'SOUL' })
	});
	return { editor, saveCustomPersona, deleteCustomPersona };
}

afterEach(() => vi.unstubAllGlobals());

describe('persona avatar editor', () => {
	it('toggles the Discord mention requirement independently of the gateway', async () => {
		const { editor } = setup();
		await editor.openBuiltinPersonaEditor('orb', 'Orb');
		render(Dialogs, { props: { editor } });
		await fireEvent.click(screen.getByRole('tab', { name: 'Agent' }));
		const label = 'Require @mention in server channels';
		const mention = screen.getByRole('switch', { name: label });
		expect(mention).toHaveAttribute('aria-checked', 'true');
		await fireEvent.click(screen.getByText(label));
		expect(mention).toHaveAttribute('aria-checked', 'false');
		expect(screen.getByRole('switch', { name: 'Run Discord gateway' })).toHaveAttribute(
			'aria-checked',
			'false'
		);
		await fireEvent.click(mention);
		expect(mention).toHaveAttribute('aria-checked', 'true');
	});

	it('opens Orb on his current face when nothing has been saved', async () => {
		const editor = createSettingsPanelPersonaEditor({
			saveCustomPersona: vi.fn(),
			deleteCustomPersona: vi.fn()
		});
		await editor.openBuiltinPersonaEditor('orb', 'Orb');
		expect(editor.personaEditorAvatarMode).toBe('face');
		expect(resolveAvatarToken(editor.personaEditorAvatarToken, 'orb')).toMatchObject({
			shape: 'circle',
			expression: 'curious',
			color: 'cobalt'
		});
	});

	it('paints a saved Orb shape instead of the shipped circle', async () => {
		const editor = createSettingsPanelPersonaEditor({
			saveCustomPersona: vi.fn(),
			deleteCustomPersona: vi.fn()
		});
		await editor.openBuiltinPersonaEditor('orb', 'Orb', {
			...ren,
			id: 'orb',
			name: 'Orb',
			avatarToken: 'f:pebble:curious:cobalt'
		});
		expect(resolveAvatarToken(editor.personaEditorAvatarToken, 'orb')).toMatchObject({
			shape: 'pebble',
			color: 'cobalt'
		});
	});

	it('previews a built-in override, edits shape and color, and undoes shuffle before saving', async () => {
		const { editor, saveCustomPersona } = setup();

		await editor.openBuiltinPersonaEditor('souma', 'Souma');
		const { container } = render(Dialogs, { props: { editor } });
		expect(screen.getByLabelText('Name')).toHaveValue('Souma');
		const button = (name: string) => screen.getByRole('button', { name });
		expect(screen.queryByRole('button', { name: 'Emoji' })).toBeNull();
		expect(screen.queryByRole('group', { name: 'Face expression' })).toBeNull();
		expect(screen.getByRole('group', { name: 'Shape' })).toBeTruthy();
		expect(screen.getByRole('group', { name: 'Color' })).toBeTruthy();
		await fireEvent.click(button('Rosewood'));
		expect(button('Rosewood')).toHaveAttribute('aria-pressed', 'true');
		await fireEvent.click(button('Cloud'));
		expect(container.querySelectorAll('[aria-label="Avatar preview"] svg')).toHaveLength(1);
		await fireEvent.click(button('Shuffle'));
		expect(editor.personaEditorAvatarToken).not.toBe('f:cloud:curious:berry');
		await fireEvent.click(button('Undo'));
		await fireEvent.click(button('Save persona'));
		expect(saveCustomPersona).toHaveBeenCalledWith(
			expect.objectContaining({
				id: 'souma',
				name: 'Souma',
				avatarToken: 'f:cloud:curious:berry',
				avatarDataUrl: undefined
			})
		);
	});

	it('opens Orb with the main agent job', async () => {
		const { editor } = setup();
		await editor.openBuiltinPersonaEditor('orb', 'Orb');
		render(Dialogs, { props: { editor } });
		expect(screen.getByLabelText('Job')).toHaveValue(
			'Keeps the roster, and hands work out only when another job matches'
		);
	});

	it('shows an empty job in Edit and saves what you type', async () => {
		const { editor, saveCustomPersona } = setup();
		await editor.openPersonaEditorForEdit({
			id: 'minako',
			name: 'Minako',
			avatarPath: '/tmp/minako.png',
			avatarToken: '',
			soulPath: '/tmp/SOUL.md',
			createdAt: 1
		});
		render(Dialogs, { props: { editor } });
		const job = screen.getByLabelText('Job');
		expect(job).toHaveValue('');
		await fireEvent.input(job, { target: { value: 'Review diffs' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Save persona' }));
		expect(saveCustomPersona).toHaveBeenCalledWith(
			expect.objectContaining({ id: 'minako', job: 'Review diffs' })
		);
	});

	it.each(['minako', 'souma'] as const)(
		'installs %s with a cobalt token instead of a PNG',
		async (id) => {
			const { editor, saveCustomPersona } = setup();
			await editor.installCatalogPersona(id, id, 'SOUL');
			expect(saveCustomPersona).toHaveBeenCalledWith({
				id,
				name: id,
				installOnly: true,
				soulMarkdown: 'SOUL',
				avatarToken: `f:${id}:cobalt`
			});
		}
	);
	it('shows the catalog save error instead of leaving the add button in place', async () => {
		const { editor } = setup();
		await editor.installCatalogPersona('minako', 'Minako', '');
		expect(editor.personaEditorError).toBe('SOUL content cannot be empty.');
	});

	it('refuses orb removal without deleting sessions', async () => {
		const deleteCustomPersona = vi.fn().mockResolvedValue({ ok: true });
		const listAllSessions = vi.spyOn(cometmind, 'listAllSessions').mockResolvedValue({
			sessions: [{ id: 'sess-1', personaId: 'orb' }]
		} as never);
		const deleteSession = vi.spyOn(cometmind, 'deleteSession').mockResolvedValue(undefined);
		const editor = createSettingsPanelPersonaEditor({
			saveCustomPersona: vi.fn(),
			deleteCustomPersona
		});

		await editor.removeCustomPersona('orb');

		expect(deleteCustomPersona).not.toHaveBeenCalled();
		expect(listAllSessions).not.toHaveBeenCalled();
		expect(deleteSession).not.toHaveBeenCalled();

		listAllSessions.mockRestore();
		deleteSession.mockRestore();
	});

	it('deletes sessions when removing an installed minako persona', async () => {
		const deleteCustomPersona = vi.fn().mockResolvedValue({ ok: true });
		const listAllSessions = vi
			.spyOn(cometmind, 'listAllSessions')
			.mockResolvedValue({ sessions: [{ id: 'sess-minako', personaId: 'minako' }] } as never);
		const deleteSession = vi.spyOn(cometmind, 'deleteSession').mockResolvedValue(undefined);
		const editor = createSettingsPanelPersonaEditor({
			saveCustomPersona: vi.fn(),
			deleteCustomPersona
		});
		vi.stubGlobal('electronAPI', { listCustomPersonas: async () => [] });

		await editor.removeCustomPersona('minako');

		expect(deleteCustomPersona).toHaveBeenCalledWith('minako');
		expect(listAllSessions).toHaveBeenCalledWith('minako');
		expect(deleteSession).toHaveBeenCalledWith('sess-minako');

		listAllSessions.mockRestore();
		deleteSession.mockRestore();
	});

	it('deletes the open persona from the editor after confirmation', async () => {
		const { editor, deleteCustomPersona } = setup();
		const listAllSessions = vi
			.spyOn(cometmind, 'listAllSessions')
			.mockResolvedValue({ sessions: [] } as never);
		const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
		vi.stubGlobal('confirm', confirm);
		await editor.openPersonaEditorForEdit(ren);
		render(Dialogs, { props: { editor, showSave: false } });

		await fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
		expect(deleteCustomPersona).not.toHaveBeenCalled();
		await fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
		await vi.waitFor(() => expect(editor.personaEditorOpen).toBe(false));
		expect(deleteCustomPersona).toHaveBeenCalledExactlyOnceWith('souma');
		listAllSessions.mockRestore();
	});

	it('ignores delayed uploads after mode changes or cancel', async () => {
		const { editor, saveCustomPersona } = setup();
		const readers: FileReader[] = [];
		vi.stubGlobal(
			'FileReader',
			class {
				result = 'data:image/png;base64,YQ==';
				readAsDataURL() {
					readers.push(this as unknown as FileReader);
				}
				abort() {}
			}
		);
		editor.openPersonaEditorForCreate();
		editor.personaEditorName = 'New';
		editor.personaEditorSoul = 'Hi';
		const { container } = render(Dialogs, { props: { editor } });
		const choose = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
		const upload = async () => {
			await choose('Image');
			await fireEvent.change(container.querySelector('input[type=file]')!, {
				target: { files: [new File(['a'], 'avatar.png', { type: 'image/png' })] }
			});
		};
		await upload();
		await editor.submitPersonaEditor();
		expect(saveCustomPersona).not.toHaveBeenCalled();
		await choose('Face');
		readers[0].onload?.call(readers[0], new ProgressEvent('load') as ProgressEvent<FileReader>);
		expect(editor.personaEditorAvatarToken).toBe('f:circle:curious');
		await upload();
		editor.closePersonaEditor();
		editor.openPersonaEditorForCreate();
		readers[1].onload?.call(readers[1], new ProgressEvent('load') as ProgressEvent<FileReader>);
		expect(editor.personaEditorAvatarToken).toBe('f:circle:curious');
		expect(saveCustomPersona).not.toHaveBeenCalled();
	});
});

describe('persona soul editor freshness', () => {
	it('blocks save when the live SOUL changed underneath the editor', async () => {
		const { editor, saveCustomPersona } = setup();
		let soul = 'initial';
		vi.stubGlobal('electronAPI', {
			listCustomPersonas: async () => [ren],
			readBuiltinSoul: async () => ({ ok: true, content: soul })
		});
		await editor.openBuiltinPersonaEditor('orb', 'Orb');
		soul = 'approved elsewhere';
		await editor.submitPersonaEditor();
		expect(saveCustomPersona).not.toHaveBeenCalled();
		expect(editor.personaEditorSoulStale).toBe(true);
		expect(editor.personaEditorError).toContain('SOUL changed');
	});
});
