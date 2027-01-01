<script lang="ts">
	import SettingsField from '../SettingsField.svelte';
	import SettingsSection from '../SettingsSection.svelte';
	import SettingsButton from '../SettingsButton.svelte';
	import { LoaderCircle, Trash2 } from '@lucide/svelte';
	import type { SettingsMemoryPanel } from '#lib/features/settings/settings-memory-panel.svelte.js';

	let { panel, personaName = '' }: { panel: SettingsMemoryPanel; personaName?: string } =
		$props();
	const owner = $derived(personaName.trim() || 'this persona');
</script>

{#if panel.s.settings}
	<SettingsSection
		title="Compaction"
		description="Compaction for {owner}. This count is not the total across bots."
	>
		{#snippet actions()}<div
				class="memory-total"
				aria-label={`${panel.s.fullMemories.length} total memories`}
			>
				<strong>{panel.s.fullMemories.length}</strong>
				<span>{owner} memories</span>
			</div>{/snippet}
		<div class="actions">
			<SettingsButton
				onclick={panel.previewCompact}
				disabled={panel.s.previewing || panel.s.compacting}
			>
				{#if panel.s.previewing}<span class="spin"><LoaderCircle size={14} /></span>{/if}
				Preview compaction
			</SettingsButton>
			<SettingsButton onclick={panel.runCompact} disabled={panel.s.compacting}>
				{#if panel.s.compacting}<span class="spin"><LoaderCircle size={14} /></span>{/if}
				Run compaction
			</SettingsButton>
		</div>
		{#if panel.s.compactionPreview}
			<div class="compaction-feedback" data-testid="compaction-preview">
				<strong>Preview</strong>
				<span>
					{panel.s.compactionPreview.to_forget.length} to forget · {panel.s
						.compactionPreview.to_merge.length}
					merge {panel.s.compactionPreview.to_merge.length === 1 ? 'cluster' : 'clusters'} ·
					{panel.s.compactionPreview.active} of {panel.s.compactionPreview.max_memories} active
				</span>
			</div>
		{/if}
		{#if panel.s.compactionResult}
			<div class="compaction-feedback success" data-testid="compaction-result">
				<strong>Compaction complete</strong>
				<span>
					{panel.s.compactionResult.before} → {panel.s.compactionResult.after} memories ·
					{Math.max(0, panel.s.compactionResult.before - panel.s.compactionResult.after)} removed
				</span>
			</div>
		{/if}
		{#if panel.s.compactionError}
			<p class="compaction-error">{panel.s.compactionError}</p>
		{/if}
	</SettingsSection>

	<SettingsSection
		title="Memories"
		description="Search, add, or remove memories stored for {owner}."
	>
		<div class="add-row">
			<div class="add-row-header">
				<span>Add memory</span>
			</div>
			<textarea
				bind:value={panel.s.newContent}
				rows="3"
				placeholder="Something the agent should remember…"
				aria-label="Memory content"
			></textarea>
			<div class="add-memory-controls">
				<SettingsField label="Kind">
					<select
						value={panel.s.newKind}
						onchange={(event) => panel.selectNewKind(event.currentTarget.value)}
					>
						<option value="fact">Fact</option>
						<option value="project">Project</option>
						<option value="preference">Preference</option>
					</select>
				</SettingsField>
				{#if panel.s.newKind === 'preference'}
					<SettingsField label="Application">
						<select
							value={panel.s.newApplicationPolicy}
							onchange={(event) =>
								panel.selectNewApplicationPolicy(
									event.currentTarget.value as 'always' | 'relevant'
								)}
						>
							<option value="relevant">When relevant</option>
							<option value="always">Always</option>
						</select>
					</SettingsField>
				{/if}
				<SettingsField label="Retention">
					<select
						bind:value={panel.s.newRetentionPolicy}
						disabled={panel.retentionLocked}
						aria-label="Retention"
					>
						<option value="decaying">Decaying</option>
						<option value="protected">Protected</option>
					</select>
					{#if panel.retentionLocked}
						<small>Always-applied preferences are protected.</small>
					{/if}
				</SettingsField>
				<div class="add-row-actions">
					<SettingsButton onclick={panel.addMemory}>Add memory</SettingsButton>
				</div>
			</div>
		</div>
		<div class="search-row">
			<input
				type="search"
				bind:value={panel.s.searchQuery}
				placeholder="Search memories…"
				spellcheck="false"
				aria-busy={panel.visibleSearching}
			/>
		</div>
		<div class="memory-list scrollbar-none">
			{#each panel.visibleMemories as memory (memory.id)}
				<article class="memory-card">
					<div>
						<div class="memory-card-heading">
							<strong>{memory.kind.replaceAll('_', ' ')}</strong>
							<span class="memory-badge">{memory.application_policy}</span>
							<span class="memory-badge">{memory.retention_policy}</span>
						</div>
						<p>{memory.content}</p>
						<small>
							weight {memory.effective_weight.toFixed(2)} · accessed {memory.access_count}
							times
						</small>
					</div>
					<SettingsButton
						variant="icon"
						class="memory-remove"
						aria-label="Delete memory"
						onclick={() => panel.removeMemory(memory.id)}
					>
						<Trash2 size={14} />
					</SettingsButton>
				</article>
			{:else}
				<p class="muted">No memories yet.</p>
			{/each}
		</div>
		{#if panel.s.memoryStatus}
			<p class="status">{panel.s.memoryStatus}</p>
		{/if}
	</SettingsSection>
{/if}

<style>
	.muted,
	.status {
		font-size: 12px;
		color: var(--text-muted);
	}
	.actions,
	.search-row {
		display: flex;
		gap: var(--space-8);
		flex-wrap: wrap;
	}

	.search-row {
		margin-top: var(--space-6);
		padding-top: var(--space-16);
		border-top: 1px solid var(--border-soft);
	}

	.memory-total {
		display: flex;
		flex: 0 0 auto;
		align-items: baseline;
		gap: var(--space-5);
		color: var(--text-muted);
	}

	.memory-total strong {
		font-size: 18px;
		color: var(--text-main);
	}

	.memory-total span {
		font-size: 11px;
	}

	.compaction-feedback {
		display: grid;
		gap: var(--space-3);
		padding: var(--space-10) var(--space-12);
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-11);
		background: var(--canvas-alpha-72);
		font-size: 12px;
		color: var(--text-muted);
	}

	.compaction-feedback strong {
		color: var(--text-main);
	}

	.compaction-feedback.success {
		border-color: color-mix(in srgb, var(--status-success) 25%, var(--border-soft));
	}

	.compaction-error {
		margin: 0;
		font-size: 12px;
		color: var(--status-error);
	}

	.search-row input {
		width: 100%;
		min-width: 0;
	}

	.add-row {
		display: grid;
		gap: var(--space-6);
	}

	.add-row-header {
		display: flex;
		align-items: center;
	}

	.add-row-header span {
		font-size: 12px;
		font-weight: 600;
		color: var(--text-muted);
	}

	.add-row textarea {
		width: 100%;
		resize: vertical;
	}

	.add-memory-controls {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr)) auto;
		gap: var(--space-8);
	}

	.add-row-actions {
		display: flex;
		grid-column: -2 / -1;
		align-self: start;
		justify-content: flex-end;
		padding-top: var(--space-24);
	}

	.memory-card-heading {
		display: flex;
		align-items: center;
		gap: var(--space-6);
		flex-wrap: wrap;
		text-transform: capitalize;
	}

	.memory-badge {
		padding: var(--space-2) var(--space-6);
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-pill);
		background: color-mix(in srgb, var(--accent) 5%, transparent);
		color: var(--text-muted);
		font-size: 9px;
		font-weight: 600;
		line-height: 1.2;
		text-transform: capitalize;
	}

	.memory-list {
		display: grid;
		gap: var(--space-8);
		max-height: 280px;
		overflow: auto;
	}

	.memory-card {
		display: flex;
		justify-content: space-between;
		gap: var(--space-12);
		padding: var(--space-12);
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-14);
		background: var(--canvas-alpha-72);
	}

	.memory-card p {
		margin: var(--space-6) 0;
		font-size: 13px;
		color: var(--text-main);
	}

	.memory-card small {
		font-size: 11px;
		color: var(--text-soft);
	}

	@media (max-width: 780px) {
		.add-memory-controls {
			grid-template-columns: 1fr;
		}
	}
</style>
