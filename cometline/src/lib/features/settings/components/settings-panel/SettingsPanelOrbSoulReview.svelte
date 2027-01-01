<script lang="ts">
	import SettingsSection from '../SettingsSection.svelte';
	import SettingsButton from '../SettingsButton.svelte';
	import type { OrbSoulHistoryEntry, OrbSoulProposalState } from '#lib/electron-api.js';
	import { refreshOrbSoulProposalPending } from '../../orb-soul-proposal-client.svelte.js';
	import { onMount } from 'svelte';

	let error = $state('');
	let busy = $state(false);
	let proposal = $state<OrbSoulProposalState | null>(null);

	async function reload() {
		proposal = await refreshOrbSoulProposalPending();
	}

	onMount(() => {
		void reload();
		const onFocus = () => {
			void reload();
		};
		window.addEventListener('focus', onFocus);
		const stopChanged = window.electronAPI?.onOrbSoulProposalChanged?.(() => {
			void reload();
		});
		return () => {
			window.removeEventListener('focus', onFocus);
			stopChanged?.();
		};
	});

	const history = $derived(proposal?.ok ? proposal.history : ([] as OrbSoulHistoryEntry[]));

	async function runReviewAction(
		action: () => Promise<{ ok: boolean; error?: string } | undefined>
	) {
		error = '';
		busy = true;
		try {
			const result = await action();
			if (result && !result.ok && result.error) error = result.error;
			await reload();
		} finally {
			busy = false;
		}
	}

	function approve() {
		if (!window.electronAPI?.approveOrbSoulProposal) return;
		return runReviewAction(() => window.electronAPI!.approveOrbSoulProposal());
	}

	function reject() {
		if (!window.electronAPI?.rejectOrbSoulProposal) return;
		return runReviewAction(async () => {
			await window.electronAPI!.rejectOrbSoulProposal();
		});
	}

	function restore(id: string) {
		if (!window.electronAPI?.restoreOrbSoulHistory) return;
		return runReviewAction(() => window.electronAPI!.restoreOrbSoulHistory(id));
	}
</script>

{#if proposal?.ok && proposal.hasProposal}
	{@const approvalDisabled = busy || proposal.stale || proposal.oversized}
	<SettingsSection
		class="orb-soul-review"
		title="Orb SOUL proposal"
		description={proposal.meta.reason}
		>{#snippet actions()}
			<div class="orb-soul-review-actions">
				<SettingsButton disabled={busy} onclick={() => void reject()}>
					Reject
				</SettingsButton>
				<SettingsButton
					variant="primary"
					disabled={approvalDisabled}
					onclick={() => void approve()}
				>
					Approve
				</SettingsButton>
			</div>{/snippet}
		{#if proposal.stale}
			<p class="orb-soul-review-warning">
				The live SOUL changed after this proposal was created. Reject it and ask Orb to
				propose again.
			</p>
		{/if}
		{#if proposal.oversized}
			<p class="orb-soul-review-warning">
				The proposed SOUL exceeds the 16 KiB limit. Reject it and ask Orb to propose a
				smaller edit.
			</p>
		{/if}
		{#if error}
			<p class="orb-soul-review-warning">{error}</p>
		{/if}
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
		title="Orb SOUL history"
		description="Restore a previous override. Reset still returns to the shipped SOUL."
	>
		<ul class="orb-soul-history-list">
			{#each history as entry (entry.id)}
				<li>
					<span>{new Date(entry.createdAt * 1000).toLocaleString()}</span>
					<SettingsButton disabled={busy} onclick={() => void restore(entry.id)}>
						Restore
					</SettingsButton>
				</li>
			{/each}
		</ul>
	</SettingsSection>
{/if}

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
