<script lang="ts">
	import SettingsSection from '../SettingsSection.svelte';
	import type { ProviderSettings } from '#lib/types.js';
	import { personaRoster, type PersonaView } from '#lib/personas/roster.svelte.js';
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
	async function installCatalog(persona: PersonaView) {
		const soul = await window.electronAPI?.readBuiltinSoul(persona.id);
		await editor.installCatalogPersona(persona.id, persona.name, soul?.ok ? soul.content : '');
	}

	function edit(persona: PersonaView) {
		if (persona.saved && !persona.canReset)
			return editor.openPersonaEditorForEdit(persona.saved);
		return editor.openBuiltinPersonaEditor(persona.id, persona.name, persona.saved);
	}

	const roster = $derived(personaRoster.forRows(app.personas.custom));
	const rows = $derived(roster.members);
	$effect(() => {
		if (editor.personaEditorOpen || rows.length === 0) return;
		void edit(rows[0]);
	});
	const availableCatalog = $derived(roster.spaces.filter((persona) => persona.canInstall));
</script>

<section class="settings-panel-frame">
	<SettingsSection inline title="Personas">
		{#snippet actions()}<SettingsButton onclick={editor.openPersonaEditorForCreate}
				>New</SettingsButton
			>{/snippet}
		<div class="persona-list">
			{#each rows as row (row.id)}
				{@const active = editor.personaEditorId === row.id}
				<button
					type="button"
					class="persona-row"
					class:selected={active}
					aria-label={row.name}
					onclick={() => edit(row)}
				>
					<PersonaMark
						avatarSrc={row.avatarSrc}
						avatarToken={row.avatarToken}
						seed={row.id}
					/>
					<span>{row.name}</span>
				</button>
			{/each}
		</div>
		<div hidden>
			{#each rows as row (row.id)}
				<div class="custom-persona-actions">
					<SettingsButton
						class="persona-action-edit"
						aria-label={`Edit ${row.name}`}
						onclick={() => edit(row)}>Edit</SettingsButton
					>
					{#if row.canDelete}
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
					{/if}
					{#if row.canReset}
						<SettingsButton
							variant="danger"
							class="persona-action-delete"
							aria-label={`Reset ${row.name}`}
							onclick={() => editor.resetBuiltinPersona(row.id)}>Reset</SettingsButton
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
