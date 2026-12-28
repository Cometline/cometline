// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import { defaultSettings } from '#lib/features/settings/schema.js';
import { ORB_JOB } from '#lib/personas/builtins.js';
import { createSettingsPanelPersonaEditor } from '../../settings-panel-persona-editor.svelte';
import SettingsPanelPersonaSection from './SettingsPanelPersonaSection.svelte';

describe('installed persona card', () => {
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
		const { container } = render(SettingsPanelPersonaSection, {
			props: { app, editor, onSelectPersona: () => {} }
		});
		expect(screen.getByText('Cometline repo work')).toBeTruthy();
		expect(container.textContent).toContain('hands work out only when another job matches');
	});

	it('shows one Orb card when an orb override is stored in custom personas', () => {
		const app = defaultSettings().app;
		app.personas.custom = [
			{
				id: 'orb',
				name: 'Orb',
				avatarPath: '',
				avatarToken: 'f:pebble:curious:cobalt',
				job: ORB_JOB,
				soulPath: '/tmp/orb/SOUL.md',
				createdAt: 1
			}
		];
		const editor = createSettingsPanelPersonaEditor({
			saveCustomPersona: vi.fn(),
			deleteCustomPersona: vi.fn()
		});
		render(SettingsPanelPersonaSection, {
			props: { app, editor, onSelectPersona: () => {} }
		});
		expect(screen.getAllByRole('radio')).toHaveLength(1);
		expect(screen.getByRole('button', { name: 'Reset Orb' })).toBeTruthy();
		expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
	});
});
