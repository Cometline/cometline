<script lang="ts">
	import type { ProviderSettings } from '#lib/types.js';
	import { CATALOG_PERSONAS } from '#lib/personas/catalog.js';
	import { ORB_JOB, builtinPersonaAvatarSrc, personaAvatarToken } from '#lib/personas/index.js';
	import { personaAvatarCache } from '#lib/personas/avatar-cache.svelte.js';
	import PersonaMark from '#lib/personas/PersonaMark.svelte';
	import SettingsButton from '../SettingsButton.svelte';
	import SettingsPanelOrbSoulReview from './SettingsPanelOrbSoulReview.svelte';
	import { orbSoulProposalPending } from '../../orb-soul-proposal-client.svelte.js';
	import type { createSettingsPanelPersonaEditor } from '../../settings-panel-persona-editor.svelte';

	let {
		app,
		editor,
		onSelectPersona
	}: {
		app: ProviderSettings['app'];
		editor: ReturnType<typeof createSettingsPanelPersonaEditor>;
		onSelectPersona: (personaId: string) => void;
	} = $props();

	const residentPersonas = [{ id: 'orb' as const, label: 'Orb', soulFilename: 'SOUL_ORB.md' }];
	async function catalogAvatarDataUrl(id: (typeof CATALOG_PERSONAS)[number]['id']) {
		const response = await fetch(builtinPersonaAvatarSrc(id, 384));
		if (!response.ok) return '';
		const blob = await response.blob();
		return await new Promise<string>((resolve, reject) => {
			const reader = new FileReader();
			reader.onload = () => resolve(String(reader.result));
			reader.onerror = () => reject(reader.error);
			reader.readAsDataURL(blob);
		});
	}

	async function installCatalog(persona: (typeof CATALOG_PERSONAS)[number]) {
		const [soul, avatarDataUrl] = await Promise.all([
			window.electronAPI?.readBuiltinSoul(persona.id),
			catalogAvatarDataUrl(persona.id).catch(() => '')
		]);
		await editor.installCatalogPersona(
			persona.id,
			persona.name,
			avatarDataUrl,
			soul?.ok ? soul.content : ''
		);
	}

	const installedIds = $derived(
		new Set(
			[...app.personas.custom, ...editor.customPersonas, ...editor.personaOverrides].map(
				(persona) => persona.id
			)
		)
	);
	const availableCatalog = $derived(
		CATALOG_PERSONAS.filter((persona) => !installedIds.has(persona.id))
	);
	const customPersonaCards = $derived(
		[
			...app.personas.custom,
			...editor.customPersonas.filter(
				(persona) => !app.personas.custom.some((saved) => saved.id === persona.id)
			)
		].filter((persona) => persona.id !== 'orb')
	);
</script>

<section class="settings-panel-frame">
	<div class="settings-section">
		<div class="settings-section-heading">
			<div>
				<h3>Persona</h3>
				<p>Chat avatar, intro animation, and SOUL system prompt</p>
			</div>
			<SettingsButton onclick={editor.openPersonaEditorForCreate}>New persona</SettingsButton>
		</div>
		<div class="icon-variant-options" role="radiogroup" aria-label="Persona">
			{#each residentPersonas as option (option.id)}
				<div
					class="icon-variant-chip custom-persona-chip"
					class:selected={app.personaId === option.id}
				>
					<button
						type="button"
						class="custom-persona-select"
						class:selected={app.personaId === option.id}
						role="radio"
						aria-checked={app.personaId === option.id}
						onclick={() => onSelectPersona(option.id)}
					>
						<PersonaMark
							avatarSrc={personaAvatarCache.avatarSrcFor(
								{ kind: 'builtin', id: option.id, label: option.label },
								96
							)}
							avatarToken={personaAvatarToken(
								{ kind: 'builtin', id: option.id, label: option.label },
								editor.personaOverrides
							)}
							seed={option.id}
						/>
						<span class="custom-persona-copy">
							<span>
								{editor.personaLabel(option.id, option.label)}
								{#if option.id === 'orb' && orbSoulProposalPending()}
									<span
										class="orb-soul-proposal-badge"
										aria-label="Pending SOUL proposal">Proposal</span
									>
								{/if}
							</span>
							{#if option.id === 'orb'}
								<span class="custom-persona-job">{ORB_JOB}</span>
							{/if}
						</span>
					</button>
					<div class="custom-persona-actions">
						<button
							type="button"
							class="persona-action-edit"
							aria-label={`Edit ${option.label}`}
							onclick={() => editor.openBuiltinPersonaEditor(option.id, option.label)}
							>Edit</button
						>
						<button
							type="button"
							class="persona-action-delete"
							aria-label={`Reset ${option.label}`}
							onclick={() => editor.resetBuiltinPersona(option.id)}>Reset</button
						>
					</div>
				</div>
			{/each}
			{#each customPersonaCards as persona (persona.id)}
				<div
					class="icon-variant-chip custom-persona-chip"
					class:selected={app.personaId === persona.id}
				>
					<button
						type="button"
						class="custom-persona-select"
						class:selected={app.personaId === persona.id}
						role="radio"
						aria-checked={app.personaId === persona.id}
						onclick={() => onSelectPersona(persona.id)}
					>
						<PersonaMark
							avatarSrc={personaAvatarCache.avatarSrcFor(
								{
									kind: 'custom',
									id: persona.id,
									label: persona.name,
									persona
								},
								96
							)}
							avatarToken={persona.avatarToken}
							seed={persona.id}
						/>
						<span class="custom-persona-copy">
							<span>{persona.name}</span>
							{#if persona.job}
								<span class="custom-persona-job">{persona.job}</span>
							{/if}
						</span>
					</button>
					<div class="custom-persona-actions">
						<button
							type="button"
							class="persona-action-edit"
							onclick={() => editor.openPersonaEditorForEdit(persona)}>Edit</button
						>
						<button
							type="button"
							class="persona-action-delete"
							onclick={() => editor.removeCustomPersona(persona.id)}>Delete</button
						>
					</div>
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
	.icon-variant-options,
	.catalog-personas {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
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

	.icon-variant-chip:hover {
		background: rgba(15, 23, 42, 0.08);
	}

	.custom-persona-chip {
		box-sizing: border-box;
		width: 220px;
		flex-direction: column;
		align-items: stretch;
		gap: 6px;
		padding: 8px;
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
		white-space: nowrap;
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
		cursor: pointer;
		border-radius: 10px;
	}

	.custom-persona-select:focus-visible {
		outline: none;
		box-shadow: 0 0 0 3px var(--pane-focus-glow);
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

	.custom-persona-select.selected {
		color: var(--hero-composer-glow-color);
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
