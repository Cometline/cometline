<script lang="ts">
	import SettingsField from '../SettingsField.svelte';
	import SettingsSection from '../SettingsSection.svelte';
	import type { TerminalAppearanceSettings } from '#lib/types.js';
	import {
		normalizeTerminalFontSize,
		TERMINAL_THEME_PRESETS
	} from '#lib/features/workspace/terminal-appearance.js';

	let { terminal = $bindable() }: { terminal: TerminalAppearanceSettings } = $props();

	let terminalTheme = $derived(TERMINAL_THEME_PRESETS[terminal.theme]);

	function updateTerminal<K extends keyof TerminalAppearanceSettings>(
		key: K,
		value: TerminalAppearanceSettings[K]
	) {
		terminal = { ...terminal, [key]: value };
	}
</script>

<SettingsSection
	title="Terminal"
	description="Choose the text size and color scheme for the built-in terminal."
>
	<div class="terminal-settings-grid">
		<div class="terminal-fields">
			<div class="terminal-inline-fields">
				<SettingsField label="Text size">
					<input
						type="number"
						min="8"
						max="32"
						value={terminal.fontSize}
						oninput={(event) =>
							updateTerminal(
								'fontSize',
								normalizeTerminalFontSize(event.currentTarget.valueAsNumber)
							)}
					/>
				</SettingsField>

				<SettingsField label="Color scheme">
					<select
						value={terminal.theme}
						onchange={(event) =>
							updateTerminal(
								'theme',
								event.currentTarget.value as typeof terminal.theme
							)}
					>
						{#each Object.entries(TERMINAL_THEME_PRESETS) as [id, preset] (id)}
							<option value={id}>{preset.label}</option>
						{/each}
					</select>
				</SettingsField>
			</div>
		</div>

		<div
			class="terminal-preview"
			style:background={terminalTheme.colors.background}
			style:color={terminalTheme.colors.foreground}
			style:font-size={`${terminal.fontSize}px`}
		>
			<div class="terminal-preview-title">cometline %</div>
			<div class="terminal-preview-line">
				<span style:color={terminalTheme.colors.green}>$ git status</span>
				<span style:color={terminalTheme.colors.cyan}> ready</span>
			</div>
			<p role="status">Preview reflects the selected text size and color scheme.</p>
		</div>
	</div>
</SettingsSection>

<style>
	.terminal-settings-grid {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(220px, 0.8fr);
		gap: var(--space-16);
		align-items: start;
	}

	.terminal-fields,
	.terminal-inline-fields {
		display: grid;
		gap: var(--space-12);
		align-content: start;
	}

	.terminal-inline-fields {
		grid-template-columns: repeat(2, minmax(0, 1fr));
		align-items: start;
	}

	.terminal-preview {
		display: grid;
		align-content: center;
		gap: var(--space-8);
		min-height: 130px;
		padding: var(--space-18);
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-14);
		overflow: hidden;
		box-shadow: inset 0 0 0 1px var(--surface-alpha-4);
	}

	.terminal-preview-title {
		font-weight: 700;
	}

	.terminal-preview-line {
		white-space: nowrap;
	}

	.terminal-preview p {
		margin: 0;
		opacity: 0.7;
		font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
		font-size: 11px;
		line-height: 1.35;
	}

	input[type='number'],
	select {
		height: 42px;
	}

	@media (max-width: 780px) {
		.terminal-settings-grid,
		.terminal-inline-fields {
			grid-template-columns: 1fr;
		}
	}
</style>
