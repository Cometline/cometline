<script lang="ts">
	import SettingsSection from '../SettingsSection.svelte';
	import type { ProviderSettings } from '#lib/types.js';
	import { CATALOG_PERSONAS } from '#lib/personas/catalog.js';
	import { ORB_JOB, resolvePersona, personaAvatarToken } from '#lib/personas/index.js';
	import { personaAvatarCache } from '#lib/personas/avatar-cache.svelte.js';
	import PersonaMark from '#lib/personas/PersonaMark.svelte';
	import SettingsButton from '../SettingsButton.svelte';
	import SettingsPanelOrbSoulReview from './SettingsPanelOrbSoulReview.svelte';
	import type { createSettingsPanelPersonaEditor } from '../../settings-panel-persona-editor.svelte';

	let {
		app,
		editor
	}: {
		app: ProviderSettings['app'];
		editor: ReturnType<typeof createSettingsPanelPersonaEditor>;
	} = $props();
	async function installCatalog(persona: (typeof CATALOG_PERSONAS)[number]) {
		const soul = await window.electronAPI?.readBuiltinSoul(persona.id);
		await editor.installCatalogPersona(persona.id, persona.name, soul?.ok ? soul.content : '');
	}

	const orb = $derived(app.personas.custom.find((row) => row.id === 'orb'));
	const rows = $derived([
		{ id: 'orb', name: orb?.name || 'Orb', job: orb ? orb.job : ORB_JOB },
		...app.personas.custom.filter((row) => row.id !== 'orb')
	]);
	$effect(() => {
		if (editor.personaEditorOpen || rows.length === 0) return;
		const first = rows[0];
		if ('soulPath' in first) void editor.openPersonaEditorForEdit(first);
		else void editor.openBuiltinPersonaEditor('orb', first.name, orb);
	});
	const availableCatalog = $derived(
		CATALOG_PERSONAS.filter((item) => !rows.some((row) => row.id === item.id))
	);
</script>

<section class="settings-panel-frame">
	<SettingsSection inline title="Personas">
		{#snippet actions()}<SettingsButton onclick={editor.openPersonaEditorForCreate}
				>New</SettingsButton
			>{/snippet}
		<div class="persona-list">
			{#each rows as row (row.id)}
				{@const resolved = resolvePersona(row.id, app.personas.custom)}
				{@const active = editor.personaEditorId === row.id}
				<button
					type="button"
					class="persona-row"
					class:selected={active}
					aria-label={row.name}
					onclick={() =>
						'soulPath' in row
							? editor.openPersonaEditorForEdit(row)
							: editor.openBuiltinPersonaEditor('orb', row.name, orb)}
				>
					<PersonaMark
						avatarSrc={personaAvatarCache.avatarSrcFor(resolved)}
						avatarToken={personaAvatarToken(resolved)}
						seed={row.id}
					/>
					<span>{row.name}</span>
				</button>
			{/each}
		</div>
		<div hidden>
			{#each rows as row (row.id)}
				<div class="custom-persona-actions">
					{#if 'soulPath' in row}
						<SettingsButton
							class="persona-action-edit"
							aria-label={`Edit ${row.name}`}
							onclick={() => editor.openPersonaEditorForEdit(row)}
							>Edit</SettingsButton
						>
						<SettingsButton
							variant="danger"
							class="persona-action-delete"
							aria-label={`Delete ${row.name}`}
							onclick={() => {
								if (
									window.confirm(`Delete ${row.name}, preferences and all chats?`)
								)
									void editor.removeCustomPersona(row.id);
							}}>Delete</SettingsButton
						>
					{:else}
						<SettingsButton
							class="persona-action-edit"
							aria-label={`Edit ${row.name}`}
							onclick={() => editor.openBuiltinPersonaEditor('orb', row.name, orb)}
							>Edit</SettingsButton
						>
						<SettingsButton
							variant="danger"
							class="persona-action-delete"
							aria-label={`Reset ${row.name}`}
							onclick={() => editor.resetBuiltinPersona('orb')}>Reset</SettingsButton
						>
					{/if}
				</div>
			{/each}
		</div>
		{#if editor.personaEditorError}
			<p class="catalog-error" role="alert">{editor.personaEditorError}</p>
		{/if}
		{#if availableCatalog.length > 0}
			<div class="catalog-personas">
				{#each availableCatalog as persona (persona.id)}
					<SettingsButton onclick={() => installCatalog(persona)}>
						Add {persona.name}
					</SettingsButton>
				{/each}
			</div>
		{/if}
	</SettingsSection>
	<SettingsPanelOrbSoulReview />
</section>

<style>
	.persona-list {
		display: grid;
		gap: var(--space-4);
	}

	.persona-row :global(img),
	.persona-row :global(svg),
	.persona-row :global(.face),
	.persona-row :global(.glyph) {
		width: 28px;
		height: 28px;
		max-width: 28px;
		flex: 0 0 28px;
		object-fit: cover;
	}

	.catalog-personas {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
		margin-top: var(--space-4);
	}

	.catalog-error {
		margin: var(--space-8) 0 0;
		color: var(--danger, var(--status-error));
		font-size: 13px;
	}

	.custom-persona-actions {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-6);
	}
</style>
