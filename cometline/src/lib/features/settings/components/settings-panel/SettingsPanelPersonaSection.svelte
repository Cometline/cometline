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
	const availableCatalog = $derived(
		CATALOG_PERSONAS.filter((item) => !rows.some((row) => row.id === item.id))
	);
</script>

<section class="settings-panel-frame">
	<div class="settings-section">
		<div class="settings-section-heading">
			<div>
				<h3>Installed personas</h3>
				<p>Jobs for new chats</p>
			</div>
			<SettingsButton onclick={editor.openPersonaEditorForCreate}>New persona</SettingsButton>
		</div>
		<div class="persona-list">
			{#each rows as row (row.id)}
				{@const resolved = resolvePersona(row.id, app.personas.custom)}
				{@const active = app.personaId === row.id}
				<article
					class="icon-variant-chip custom-persona-chip"
					class:selected={active}
					aria-label={row.name}
				>
					<div class="custom-persona-select">
						<PersonaMark
							avatarSrc={personaAvatarCache.avatarSrcFor(resolved)}
							avatarToken={personaAvatarToken(resolved)}
							seed={row.id}
						/>
						<span class="custom-persona-copy">
							<span
								>{row.name}
								{#if active}<span class="orb-soul-proposal-badge">Active</span>{/if}
								{#if row.id === 'orb' && orbSoulProposalPending()}<span
										class="orb-soul-proposal-badge"
										aria-label="Pending SOUL proposal">Proposal</span
									>{/if}</span
							>
							<span class="custom-persona-job">{row.job?.trim() || 'No job set'}</span
							>
						</span>
					</div>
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
				</article>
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
		grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
		gap: 10px;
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
		display: inline-flex;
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
		min-height: 112px;
		flex-direction: column;
		align-items: stretch;
		justify-content: space-between;
		gap: 10px;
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
