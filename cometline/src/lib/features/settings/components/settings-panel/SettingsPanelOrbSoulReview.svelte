<script lang="ts">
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
	<div class="orb-soul-review settings-section">
		<div class="settings-section-heading">
			<div>
				<h3>Orb SOUL proposal</h3>
				<p>{proposal.meta.reason}</p>
			</div>
			<div class="orb-soul-review-actions">
				<button
					type="button"
					class="secondary"
					disabled={busy}
					onclick={() => void reject()}
				>
					Reject
				</button>
				<button
					type="button"
					class="primary"
					disabled={busy || proposal.stale || proposal.oversized}
					onclick={() => void approve()}
				>
					Approve
				</button>
			</div>
		</div>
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
	</div>
{/if}

{#if history.length > 0}
	<div class="orb-soul-history settings-section">
		<div class="settings-section-heading">
			<div>
				<h3>Orb SOUL history</h3>
				<p>Restore a previous override. Reset still returns to the shipped SOUL.</p>
			</div>
		</div>
		<ul class="orb-soul-history-list">
			{#each history as entry (entry.id)}
				<li>
					<span>{new Date(entry.createdAt * 1000).toLocaleString()}</span>
					<button
						type="button"
						class="secondary"
						disabled={busy}
						onclick={() => void restore(entry.id)}
					>
						Restore
					</button>
				</li>
			{/each}
		</ul>
	</div>
{/if}

<style>
	.orb-soul-review,
	.orb-soul-history {
		margin-top: 1rem;
	}

	.orb-soul-review-actions {
		display: flex;
		gap: 0.5rem;
	}

	.orb-soul-review-warning {
		color: var(--danger, #c0392b);
		margin: 0.5rem 0;
	}

	.orb-soul-diff-grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.75rem;
		margin-top: 0.75rem;
	}

	.orb-soul-diff-grid h4 {
		margin: 0 0 0.35rem;
		font-size: 0.85rem;
	}

	.orb-soul-diff-grid pre {
		margin: 0;
		max-height: 16rem;
		overflow: auto;
		border: 1px solid var(--border, #333);
		border-radius: 0.5rem;
		padding: 0.5rem;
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
		gap: 0.5rem;
	}

	.orb-soul-history-list li {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 1rem;
	}
</style>
