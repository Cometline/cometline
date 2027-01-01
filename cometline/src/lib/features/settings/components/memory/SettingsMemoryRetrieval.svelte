<script lang="ts">
	import SettingsField from '../SettingsField.svelte';
	import SettingsSection from '../SettingsSection.svelte';
	import SettingsToggle from '../SettingsToggle.svelte';
	import type { SettingsMemoryPanel } from '#lib/features/settings/settings-memory-panel.svelte.js';

	let { panel }: { panel: SettingsMemoryPanel } = $props();
</script>

{#if panel.s.settings}
	<SettingsSection
		title="Retrieval & lifecycle"
		description="Control when memories are retrieved, extracted, and aged out."
	>
		<div class="settings-grid">
			<div class="memory-composition-note">
				<strong>What gets added to a prompt</strong>
				<p>
					Up to 3 user preferences, {panel.s.settings.task_outcome_limit} relevant task
					{panel.s.settings.task_outcome_limit === 1 ? 'outcome' : 'outcomes'}, and
					{panel.s.settings.max_retrieved} semantic
					{panel.s.settings.max_retrieved === 1 ? 'memory' : 'memories'}. These groups
					share 5% of the available context, capped at 4,096 tokens.
				</p>
			</div>

			<div class="toggles">
				<SettingsToggle
					label="Auto retrieve"
					bind:checked={panel.s.settings.auto_retrieve}
				/>
				<SettingsToggle
					label="Auto summarize"
					bind:checked={panel.s.settings.auto_extract}
				/>
			</div>

			<div class="sliders">
				<SettingsField
					label="Similarity threshold ({Math.round(
						panel.s.settings.similarity_threshold * 100
					)}%)"
				>
					<input
						type="range"
						min="0"
						max="1"
						step="0.05"
						bind:value={panel.s.settings.similarity_threshold}
					/>
				</SettingsField>
				<SettingsField
					label="Semantic memories in prompt ({panel.s.settings.max_retrieved})"
				>
					<input
						type="range"
						min="1"
						max="20"
						bind:value={panel.s.settings.max_retrieved}
					/>
				</SettingsField>
				<SettingsField
					label="Task outcomes in prompt ({panel.s.settings.task_outcome_limit})"
				>
					<input
						type="range"
						min="1"
						max="10"
						bind:value={panel.s.settings.task_outcome_limit}
					/>
					<p class="field-hint">
						Semantically relevant task outcomes, up to {panel.s.settings
							.task_outcome_limit}.
					</p>
				</SettingsField>
				<SettingsField
					label="Decay half-life (days): {panel.s.settings.lifecycle
						.decay_half_life_days}"
				>
					<input
						type="range"
						min="7"
						max="90"
						bind:value={panel.s.settings.lifecycle.decay_half_life_days}
					/>
				</SettingsField>
				<SettingsField label="Max memories: {panel.s.settings.lifecycle.max_memories}">
					<input
						type="range"
						min="100"
						max="2000"
						step="50"
						bind:value={panel.s.settings.lifecycle.max_memories}
					/>
				</SettingsField>
			</div>
		</div>
	</SettingsSection>
{/if}

<style>
	.memory-composition-note {
		display: grid;
		gap: var(--space-3);
		padding: var(--space-10) var(--space-12);
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-11);
		background: var(--accent-alpha-4);
		font-size: 12px;
		line-height: 1.45;
	}

	.memory-composition-note strong {
		color: var(--text-main);
	}

	.memory-composition-note p {
		margin: 0;
		color: var(--text-muted);
	}

	.toggles {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-12);
	}

	.sliders {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-12);
	}

	input[type='range'] {
		width: 100%;
	}

	@media (max-width: 780px) {
		.toggles,
		.sliders {
			grid-template-columns: 1fr;
		}
	}
</style>
