<script lang="ts">
	import { onMount } from 'svelte';
	import { onPersonasChanged } from '#lib/personas/changes.js';
	import SettingsSection from '../SettingsSection.svelte';
	import SettingsButton from '../SettingsButton.svelte';
	import { personaApi, type SoulHistory } from '../../persona-api';
	import { createReplyGuard } from '../../persona-sync';

	let histories = $state.raw<SoulHistory[]>([]);
	let error = $state<{ personaId: string; message: string } | null>(null);
	let busy = $state(false);
	const guard = createReplyGuard();

	async function refresh() {
		const isCurrent = guard.restart();
		let next: SoulHistory[] = [];
		try {
			next = await personaApi.listSoulHistories();
		} catch {
			/* an unreadable list shows no history */
		}
		if (isCurrent()) histories = next;
	}

	function reload() {
		void refresh();
	}

	onMount(() => {
		reload();
		return onPersonasChanged(reload);
	});

	async function restore(personaId: string, entryId: string) {
		error = null;
		busy = true;
		try {
			const result = await personaApi.restoreSoulHistory(personaId, entryId);
			if (!result.ok) error = { personaId, message: result.error };
		} catch (cause) {
			error = { personaId, message: cause instanceof Error ? cause.message : String(cause) };
		}
		await refresh();
		busy = false;
	}
</script>

<svelte:window onfocus={reload} />

{#each histories as { personaId, personaName, history } (personaId)}
	<SettingsSection
		class="orb-soul-history"
		title="{personaName} SOUL history"
		description="Restore a previous version of this SOUL."
	>
		{#if error?.personaId === personaId}
			<p class="orb-soul-history-error" role="alert">{error.message}</p>
		{/if}
		<ul class="orb-soul-history-list">
			{#each history as entry (entry.id)}
				<li>
					<span
						>{new Date(entry.createdAt * 1000).toLocaleString()}{entry.proposed
							? ' (unapproved proposal)'
							: ''}</span
					>
					<SettingsButton
						disabled={busy}
						onclick={() => void restore(personaId, entry.id)}
					>
						Restore
					</SettingsButton>
				</li>
			{/each}
		</ul>
	</SettingsSection>
{/each}

<style>
	.orb-soul-history-error {
		color: var(--danger, var(--review-danger));
		margin: var(--space-0_5rem) 0;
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
