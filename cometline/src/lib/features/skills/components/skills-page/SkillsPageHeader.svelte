<script lang="ts">
	import SettingsButton from '#lib/features/settings/components/SettingsButton.svelte';
	import type { SkillsTab } from '#lib/features/skills/skills-page-controller.svelte.js';
	import { skillDraftsStore } from '#lib/stores/skill-drafts.svelte.js';

	let {
		tab,
		status,
		busy,
		archivedCount = 0,
		onSelectTab,
		onRefresh,
		onSync
	}: {
		tab: SkillsTab;
		status: string;
		busy: boolean;
		archivedCount?: number;
		onSelectTab: (tab: SkillsTab) => void;
		onRefresh: () => void;
		onSync: () => void;
	} = $props();
</script>

<header class="page-header">
	<div class="view-toggle segment-group" role="group" aria-label="Switch view">
		<button
			type="button"
			class="view-btn segment-option"
			class:active={tab === 'drafts'}
			aria-pressed={tab === 'drafts'}
			onclick={() => onSelectTab('drafts')}
		>
			Drafts
			{#if skillDraftsStore.hasDrafts}
				<span>{skillDraftsStore.count}</span>
			{/if}
		</button>
		<button
			type="button"
			class="view-btn segment-option"
			class:active={tab === 'skills'}
			aria-pressed={tab === 'skills'}
			onclick={() => onSelectTab('skills')}
		>
			Skills
		</button>
		<button
			type="button"
			class="view-btn segment-option"
			class:active={tab === 'archived'}
			aria-pressed={tab === 'archived'}
			onclick={() => onSelectTab('archived')}
		>
			Archived
			{#if archivedCount > 0}
				<span>{archivedCount}</span>
			{/if}
		</button>
	</div>
	{#if status}
		<p class="page-status">{status}</p>
	{/if}
	<div class="page-header-actions">
		<span class={['header-button-slot', { 'header-button-hidden': tab !== 'skills' }]}>
			<SettingsButton
				onclick={onSync}
				disabled={busy || tab !== 'skills'}
				aria-hidden={tab !== 'skills'}
				tabindex={tab === 'skills' ? 0 : -1}
			>
				Sync symlinks
			</SettingsButton>
		</span>
		<SettingsButton onclick={onRefresh} disabled={busy}>
			{busy
				? 'Loading...'
				: tab === 'drafts'
					? 'Refresh drafts'
					: tab === 'archived'
						? 'Refresh archived'
						: 'Refresh skills'}
		</SettingsButton>
	</div>
</header>

<style>
	.page-header {
		width: 100%;
		min-width: 0;
		display: flex;
		flex-wrap: nowrap;
		justify-content: space-between;
		gap: var(--space-12) var(--space-16);
		align-items: flex-start;
	}

	.page-header p {
		min-width: 0;
		margin: 0;
		padding-left: var(--space-14);
		font-size: 12px;
		line-height: 1.5;
		color: var(--text-muted);
	}

	.page-header-actions {
		display: flex;
		flex: 0 0 auto;
		gap: var(--space-8);
		align-items: center;
		margin-left: auto;
	}

	.header-button-slot {
		display: flex;
	}

	.header-button-hidden {
		visibility: hidden;
	}

	.view-toggle {
		position: sticky;
		top: 12px;
		z-index: 2;
		flex: 0 0 auto;
	}

	.view-btn span {
		margin-left: var(--space-4);
		font-size: 10px;
		font-weight: 700;
		padding: var(--space-1) var(--space-6);
		border-radius: var(--radius-pill);
		background: var(--ink-alpha-8);
	}

	.page-status {
		flex: 1;
		margin: 0;
		padding-left: var(--space-14);
	}

	@media (max-width: 980px) {
		.page-header {
			flex-wrap: wrap;
		}

		.page-header-actions {
			margin-left: 0;
		}
	}

	@container main-pane (max-width: 760px) {
		.page-header {
			flex-wrap: wrap;
		}

		.page-header-actions {
			margin-left: 0;
		}
	}
</style>
