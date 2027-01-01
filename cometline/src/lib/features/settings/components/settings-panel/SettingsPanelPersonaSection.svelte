<script lang="ts">
	import type { ProviderSettings } from '#lib/types.js';
	import { CATALOG_PERSONAS } from '#lib/personas/catalog.js';
	import { ORB_JOB, resolvePersona, personaAvatarToken } from '#lib/personas/index.js';
	import { personaAvatarCache } from '#lib/personas/avatar-cache.svelte.js';
	import PersonaMark from '#lib/personas/PersonaMark.svelte';
	import SettingsButton from '../SettingsButton.svelte';
	import SettingsPanelOrbSoulReview from './SettingsPanelOrbSoulReview.svelte';
	import { orbSoulProposalPending } from '../../orb-soul-proposal-client.svelte.js';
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
	<div class="settings-section">
		<div class="settings-section-heading">
			<h3>Personas</h3>
			<SettingsButton onclick={editor.openPersonaEditorForCreate}>New</SettingsButton>
		</div>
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
						<button
							type="button"
							class="persona-action-edit"
							aria-label={`Edit ${row.name}`}
							onclick={() => editor.openPersonaEditorForEdit(row)}>Edit</button
						>
							<button
								type="button"
								class="persona-action-delete"
								aria-label={`Delete ${row.name}`}
								onclick={() => {
									if (
										window.confirm(
											`Delete ${row.name}, preferences and all chats?`
										)
									)
										void editor.removeCustomPersona(row.id);
								}}>Delete</button
							>
						{:else}
							<button
								type="button"
								class="persona-action-edit"
								aria-label={`Edit ${row.name}`}
								onclick={() =>
									editor.openBuiltinPersonaEditor('orb', row.name, orb)}
								>Edit</button
							>
							<button
								type="button"
								class="persona-action-delete"
								aria-label={`Reset ${row.name}`}
								onclick={() => editor.resetBuiltinPersona('orb')}>Reset</button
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
	</div>
	<SettingsPanelOrbSoulReview />
</section>

<style>
	.persona-list {
		display: grid;
		gap: 4px;
	}

	.persona-row {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 100%;
		min-width: 0;
		padding: 8px;
		border: 0;
		border-radius: 12px;
		background: transparent;
		text-align: left;
		font: inherit;
		font-size: 13px;
		font-weight: 650;
		color: var(--text-main);
		cursor: pointer;
	}

	.persona-row.selected {
		background: rgba(15, 23, 42, 0.06);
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
		gap: 8px;
		margin-top: 4px;
	}

	.catalog-error {
		margin: 8px 0 0;
		color: var(--danger, #b42318);
		font-size: 13px;
	}

	.icon-variant-chip {
		display: flex;
		width: 100%;
		align-items: center;
		gap: 10px;
		border: 1px solid var(--border-soft);
		border-radius: 14px;
		background: rgba(255, 255, 255, 0.76);
		padding: 8px 12px 8px 8px;
		font: inherit;
		font-size: 13px;
		font-weight: 650;
		color: var(--text-main);
	}

	.icon-variant-chip.selected {
		border-color: var(--pane-focus-border);
		box-shadow: 0 0 0 3px var(--pane-focus-glow);
	}

	.icon-variant-chip:not(.custom-persona-chip):hover {
		background: rgba(15, 23, 42, 0.08);
	}

	.custom-persona-chip {
		box-sizing: border-box;
		width: 100%;
		min-height: 44px;
		flex-direction: row;
		align-items: center;
		justify-content: flex-start;
		gap: 8px;
		padding: 12px;
	}

	.custom-persona-copy {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 2px;
		min-width: 0;
		overflow: hidden;
	}

	.custom-persona-copy span {
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		overflow-wrap: anywhere;
	}

	.custom-persona-job {
		font-size: 11px;
		font-weight: 500;
		color: color-mix(in srgb, var(--text-main) 62%, transparent);
	}

	.orb-soul-proposal-badge {
		margin-left: 6px;
		padding: 1px 6px;
		border-radius: 999px;
		font-size: 10px;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		background: color-mix(in srgb, var(--pane-focus-border) 22%, transparent);
		color: var(--pane-focus-border);
	}

	.custom-persona-select {
		display: flex;
		align-items: center;
		width: 100%;
		min-width: 0;
		gap: 10px;
		border: none;
		background: none;
		padding: 0;
		font: inherit;
		font-size: 13px;
		font-weight: 650;
		color: var(--text-main);

		border-radius: 10px;
	}

	.custom-persona-select :global(img),
	.custom-persona-select :global(.face),
	.custom-persona-select :global(.glyph) {
		width: 40px;
		height: 40px;
		object-fit: cover;
	}

	.custom-persona-select :global(img) {
		border-radius: 999px;
	}

	.custom-persona-chip.selected {
		border-color: var(--pane-focus-border);
		box-shadow: 0 0 0 3px var(--pane-focus-glow);
	}

	.custom-persona-actions {
		display: flex;
		justify-content: flex-end;
		gap: 6px;
	}

	.custom-persona-actions button {
		border: 1px solid var(--border-soft);
		border-radius: 8px;
		background: rgba(255, 255, 255, 0.82);
		padding: 4px 9px;
		font: inherit;
		font-size: 11px;
		font-weight: 600;
		color: var(--text-muted);
		cursor: pointer;
		transition:
			background 140ms ease,
			border-color 140ms ease,
			color 140ms ease;
	}

	.custom-persona-actions button:hover {
		background: rgba(15, 23, 42, 0.08);
		color: var(--text-main);
	}

	.custom-persona-actions .persona-action-delete:hover {
		background: rgba(180, 35, 24, 0.08);
		border-color: rgba(180, 35, 24, 0.22);
		color: var(--status-error);
	}
</style>
