<script lang="ts">
	import SettingsButton from '#lib/features/settings/components/SettingsButton.svelte';
	import type { SkillsPageController } from '#lib/features/skills/skills-page-controller.svelte.js';
	import type { SkillResource } from '#lib/types.js';
	import { skillExpiryLabel } from '#lib/features/skills/skill-expiry.js';
	import { skillUpdatesStore } from '#lib/stores/skill-updates.svelte.js';
	import SkillsListPanel from './SkillsListPanel.svelte';
	import SkillsListRow from './SkillsListRow.svelte';
	import SkillsPreviewPanel from './SkillsPreviewPanel.svelte';

	let { controller }: { controller: SkillsPageController } = $props();

	let countLabel = $derived(
		controller.filteredSkills.length === controller.skills.length
			? String(controller.skills.length)
			: `${controller.filteredSkills.length} / ${controller.skills.length}`
	);

	function previewNotice(page: SkillsPageController): string {
		const skill = page.selectedSkill?.skill;
		if (!skill) return '';
		if (!page.canEditSkill) return 'This bundled skill is read-only.';
		if (skill.origin !== 'self-improvement') return '';
		if (skill.pinned) return 'Pinned. This skill does not expire.';
		return skillExpiryLabel(skill.expires_at, skill.status, Date.now(), skill.pinned);
	}

	function badgesFor(skill: SkillResource): string[] {
		const badges: string[] = [];
		if (skill.user_invoked) badges.push('cstack');
		if (skill.origin === 'self-improvement') badges.push('self-improvement');
		if (skillUpdatesStore.recent.includes(skill.name)) badges.push('recent');
		const expiry = skillExpiryLabel(skill.expires_at, skill.status, Date.now(), skill.pinned);
		if (expiry) badges.push(expiry);
		if (skill.status === 'stale') badges.push('stale');
		if (skill.pinned) badges.push('pinned');
		if (skill.is_symlink) badges.push('symlink');
		if (!skill.can_edit) badges.push('read-only');
		return badges;
	}
</script>

<SkillsListPanel title="Available" {countLabel}>
	{#snippet toolbar()}
		<input
			class="skill-search"
			type="search"
			bind:value={controller.skillSearch}
			placeholder="Search skills by name, description, path, or tag…"
			spellcheck="false"
		/>
		{#if controller.skillTagOptions.length > 0}
			<div class="tag-filters" role="group" aria-label="Filter by tag">
				{#each controller.skillTagOptions as tag (tag.id)}
					<button
						type="button"
						class="tag-filter"
						class:active={controller.selectedTags.includes(tag.id)}
						aria-pressed={controller.selectedTags.includes(tag.id)}
						onclick={() => controller.toggleTag(tag.id)}
					>
						{tag.label}
					</button>
				{/each}
			</div>
		{/if}
	{/snippet}
	{#if controller.filteredSkills.length === 0}
		<p class="page-muted skill-empty">No skills match your search or tags.</p>
	{:else}
		{#each controller.filteredSkills as skill (skill.name)}
			<SkillsListRow
				name={skill.name}
				description={skill.description}
				active={controller.selectedSkillName === skill.name}
				unseen={skillUpdatesStore.unseen.includes(skill.name)}
				badges={badgesFor(skill)}
				onclick={() => void controller.openSkill(skill.name)}
			/>
		{/each}
	{/if}
	{#snippet footer()}
		{#if controller.skillErrors.length > 0}
			<div class="skill-errors">
				{#each controller.skillErrors as error, i (i)}
					<p>{error}</p>
				{/each}
			</div>
		{/if}
	{/snippet}
</SkillsListPanel>

<SkillsPreviewPanel
	loading={controller.contentBusy}
	loadingLabel="Loading skill…"
	emptyLabel="Select a skill to preview it."
	item={controller.selectedSkill?.skill ?? null}
	path={controller.selectedSkill?.skill.path}
	notice={previewNotice(controller)}
	readonly={!controller.canEditSkill}
	bind:value={controller.skillContent}
>
	{#snippet actions()}
		<SettingsButton
			disabled={controller.saveBusy ||
				controller.busy ||
				!controller.skillDirty ||
				!controller.canEditSkill}
			onclick={() => void controller.saveSkill(controller.selectedSkillId)}
		>
			{controller.saveBusy ? 'Saving...' : 'Save'}
		</SettingsButton>
		{#if controller.selectedSkill?.skill.origin === 'self-improvement'}
			<SettingsButton
				disabled={controller.busy}
				onclick={() =>
					void controller.togglePin(
						controller.selectedSkillId,
						!controller.selectedSkill?.skill.pinned
					)}
			>
				{controller.selectedSkill?.skill.pinned ? 'Unpin' : 'Pin'}
			</SettingsButton>
		{/if}
		{#if controller.canDeleteSkill}
			<SettingsButton
				variant="danger"
				disabled={controller.busy || controller.saveBusy}
				title={`Delete ${controller.selectedSkill?.skill.path}`}
				onclick={controller.requestDeleteSelectedSkill}
			>
				Delete
			</SettingsButton>
		{/if}
	{/snippet}
</SkillsPreviewPanel>

<style>
	.page-muted {
		margin: var(--space-6) 0 0;
		font-size: 12px;
		line-height: 1.5;
		color: var(--text-muted);
	}

	.tag-filters {
		--chip-row: calc(1lh + 8px);
		display: flex;
		flex: 0 0 auto;
		flex-wrap: wrap;
		align-content: flex-start;
		gap: var(--space-6);
		min-height: var(--chip-row);
		max-height: calc(3 * var(--chip-row) + 12px);
		margin: -2px 0 var(--space-8);
		padding-right: var(--space-2);
		overflow-y: auto;
		overscroll-behavior: contain;
		scrollbar-width: thin;
		scrollbar-color: var(--ink-alpha-28) transparent;
	}

	.tag-filters::-webkit-scrollbar {
		width: 6px;
	}

	.tag-filters::-webkit-scrollbar-thumb {
		border-radius: var(--radius-pill);
		background: var(--ink-alpha-28);
	}

	.tag-filter {
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-pill);
		background: transparent;
		color: var(--text-muted);
		font: inherit;
		font-size: 11px;
		line-height: 1.2;
		font-weight: 700;
		padding: var(--space-3) var(--space-8);
		cursor: pointer;
	}

	.tag-filter.active {
		background: var(--accent-alpha-10);
		border-color: var(--accent-alpha-28);
		color: var(--text-main);
	}

	.skill-search {
		flex: 0 0 auto;
		margin-bottom: var(--space-8);
		padding: var(--space-8) var(--space-10);
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-10);
		background: var(--app-bg);
		color: var(--text-main);
		font: inherit;
		font-size: 12px;
	}

	.skill-empty,
	.skill-errors {
		padding: var(--space-10) var(--space-12);
	}

	.skill-errors p {
		margin: 0 0 var(--space-6);
		font-size: 11px;
		color: var(--text-muted);
	}
</style>
