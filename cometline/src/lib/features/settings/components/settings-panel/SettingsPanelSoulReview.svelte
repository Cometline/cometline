<script lang="ts">
	import SettingsSection from '../SettingsSection.svelte';
	import SettingsButton from '../SettingsButton.svelte';
	import {
		runSoulReviewAction,
		soulReviews,
		watchSoulReviews
	} from '../../soul-reviews.svelte.js';
	import { onMount } from 'svelte';

	let error = $state<{ personaId: string; message: string } | null>(null);
	let busy = $state(false);

	onMount(watchSoulReviews);

	async function run(personaId: string, action: Parameters<typeof runSoulReviewAction>[0]) {
		error = null;
		busy = true;
		const message = await runSoulReviewAction(action);
		if (message) error = { personaId, message };
		busy = false;
	}
</script>

{#snippet failure(personaId: string)}
	{#if error?.personaId === personaId}
		<p class="orb-soul-review-warning" role="alert">{error.message}</p>
	{/if}
{/snippet}

{#each soulReviews() as { personaId, personaName, proposal, history } (personaId)}
	{#if proposal}
		<SettingsSection
			class="orb-soul-review"
			title="{personaName} SOUL proposal"
			description={proposal.meta.reason}
			>{#snippet actions()}
				<div class="orb-soul-review-actions">
					<SettingsButton
						disabled={busy}
						onclick={() =>
							void run(personaId, (api) => api.rejectSoulProposal(personaId))}
					>
						Reject
					</SettingsButton>
					<SettingsButton
						variant="primary"
						disabled={busy || proposal.stale || proposal.oversized}
						onclick={() =>
							void run(personaId, (api) => api.approveSoulProposal(personaId))}
					>
						Approve
					</SettingsButton>
				</div>{/snippet}
			{#if proposal.stale}
				<p class="orb-soul-review-warning">
					The live SOUL changed after this proposal was created. Reject it and ask {personaName}
					to propose again.
				</p>
			{/if}
			{#if proposal.oversized}
				<p class="orb-soul-review-warning">
					The proposed SOUL exceeds the 16 KiB limit. Reject it and ask {personaName} to propose
					a smaller edit.
				</p>
			{/if}
			{@render failure(personaId)}
			<div class="orb-soul-diff-grid" aria-label="SOUL diff">
				<div>
					<h4>Current SOUL</h4>
					<pre>{proposal.currentContent}</pre>
				</div>
				<div>
					<h4>Proposed SOUL</h4>
					<pre>{proposal.proposedContent}</pre>
				</div>
			</div>
		</SettingsSection>
	{/if}

	{#if history.length > 0}
		<SettingsSection
			class="orb-soul-history"
			title="{personaName} SOUL history"
			description="Restore a previous version of this SOUL."
		>
			{#if !proposal}{@render failure(personaId)}{/if}
			<ul class="orb-soul-history-list">
				{#each history as entry (entry.id)}
					<li>
						<span>{new Date(entry.createdAt * 1000).toLocaleString()}</span>
						<SettingsButton
							disabled={busy}
							onclick={() =>
								void run(personaId, (api) =>
									api.restoreSoulHistory(personaId, entry.id)
								)}
						>
							Restore
						</SettingsButton>
					</li>
				{/each}
			</ul>
		</SettingsSection>
	{/if}
{/each}

<style>
	.orb-soul-review-actions {
		display: flex;
		gap: var(--space-0_5rem);
	}

	.orb-soul-review-warning {
		color: var(--danger, var(--review-danger));
		margin: var(--space-0_5rem) 0;
	}

	.orb-soul-diff-grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-0_75rem);
		margin-top: var(--space-0_75rem);
	}

	.orb-soul-diff-grid h4 {
		margin: 0 0 0.35rem;
		font-size: 0.85rem;
	}

	.orb-soul-diff-grid pre {
		margin: 0;
		max-height: 16rem;
		overflow: auto;
		border: 1px solid var(--border, var(--review-border));
		border-radius: var(--radius-0_5rem);
		padding: var(--space-0_5rem);
		font-family: var(--font-mono, monospace);
		font-size: 0.75rem;
		line-height: 1.4;
		white-space: pre-wrap;
	}

	.orb-soul-history-list {
		list-style: none;
		padding: 0;
		margin: 0;
		display: grid;
		gap: var(--space-0_5rem);
	}

	.orb-soul-history-list li {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: var(--space-1rem);
	}
</style>
