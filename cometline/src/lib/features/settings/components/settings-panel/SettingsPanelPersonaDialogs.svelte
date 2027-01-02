<script lang="ts">
	import SettingsField from '../SettingsField.svelte';
	import SettingsSection from '../SettingsSection.svelte';
	import SettingsButton from '../SettingsButton.svelte';
	import SecretInput from '../SecretInput.svelte';
	import { isStoredSecret } from '#lib/stored-secret.js';
	import HeroGlowSection from '../appearance/HeroGlowSection.svelte';
	import SettingsMemoryLibrary from '../memory/SettingsMemoryLibrary.svelte';
	import { createSettingsMemoryPanel } from '../../settings-memory-panel.svelte.js';
	import { modelStore } from '#lib/stores/model.svelte.js';
	import { modelLabel, overrideLabel, selectedOverride } from '../../persona-model';
	import { fade, fly } from 'svelte/transition';
	import SettingsToggle from '../SettingsToggle.svelte';
	import { loadWorkspacePaths } from '#lib/workspaces/load-workspace-paths.js';
	import type { createSettingsPanelPersonaEditor } from '../../settings-panel-persona-editor.svelte';
	import PersonaMark from '#lib/personas/PersonaMark.svelte';
	import { DEFAULT_FACE_EXPRESSION } from '#lib/personas/face-action.js';
	import {
		FACE_COLORS,
		FACE_SHAPES,
		faceToken,
		resolveAvatarToken,
		type FaceColorId,
		type FaceShapeId
	} from '#lib/personas/face-token.js';

	let {
		editor,
		showSave = true
	}: {
		editor: ReturnType<typeof createSettingsPanelPersonaEditor>;
		showSave?: boolean;
	} = $props();

	const personaMemory = createSettingsMemoryPanel({
		getProviders: () => [],
		getSavedEmbedding: () => undefined,
		getPersonaId: () => editor.personaEditorId
	});
	let loadedPersonaId = '';
	$effect(() => {
		const id = editor.personaEditorId ?? '';
		if (id === loadedPersonaId) return;
		loadedPersonaId = id;
		personaMemory.s.newContent = '';
		void personaMemory.reload();
	});
	let workspacePaths = $state<string[]>([]);
	$effect(() => {
		void loadWorkspacePaths().then((result) => {
			workspacePaths = result.paths;
		});
	});
	const discord = $derived(editor.preferences.discord);
	const discordProviders = $derived([
		...new Set(modelStore.options.map((option) => option.providerId))
	]);
	const discordModels = (providerId: string) =>
		modelStore.options
			.filter((option) => option.providerId === providerId)
			.map((option) => option.modelId);
	const selected = $derived(selectedOverride(editor.preferences.values, modelStore.options));
	const requested = $derived(overrideLabel(editor.preferences.values));
	function selectModel(event: Event) {
		const id = (event.currentTarget as HTMLSelectElement).value;
		const option = modelStore.options.find((item) => item.id === id);
		if (option)
			editor.preferences.setModel({ providerId: option.providerId, modelId: option.modelId });
		else if (!id) editor.preferences.setModel(null);
	}
	let personaAvatarFileInput: HTMLInputElement | undefined;
	const spec = $derived(
		resolveAvatarToken(editor.personaEditorAvatarToken, editor.personaEditorId ?? '')
	);
	const faceShape = $derived<FaceShapeId>(spec.kind === 'face' ? spec.shape : 'circle');
	const faceColor = $derived<FaceColorId>(
		spec.kind === 'face' ? (spec.color ?? 'slate') : 'slate'
	);

	function setFace(shape: FaceShapeId, color: FaceColorId) {
		editor.setPersonaAvatarMode('face');
		editor.personaEditorAvatarToken = faceToken(shape, DEFAULT_FACE_EXPRESSION, color);
	}
</script>

{#if editor.soulPreviewOpen}
	<div class="soul-preview-overlay" transition:fade={{ duration: 100 }}>
		<button
			class="soul-preview-scrim"
			aria-label="Close SOUL preview"
			onclick={editor.closeSoulPreview}
		></button>
		<div
			class="soul-preview-panel"
			role="dialog"
			aria-modal="true"
			aria-label="SOUL preview"
			transition:fly={{ y: 8, duration: 140 }}
		>
			<div class="soul-preview-header">
				<h4>{editor.soulPreviewLabel} — SOUL.md</h4>
				<div class="soul-preview-header-actions">
					<SettingsButton onclick={editor.copySoulPreview}>
						{editor.soulPreviewCopied ? 'Copied' : 'Copy'}
					</SettingsButton>
					<SettingsButton onclick={editor.closeSoulPreview}>Close</SettingsButton>
				</div>
			</div>
			<pre class="soul-preview-body">{editor.soulPreviewText}</pre>
		</div>
	</div>
{/if}

{#if editor.personaEditorOpen}
	<div class="persona-filters segment-group" role="tablist" aria-label="Persona settings">
		<SettingsButton
			variant="segment"
			role="tab"
			selected={editor.personaFilter === 'identity'}
			aria-selected={editor.personaFilter === 'identity'}
			onclick={() => editor.setPersonaFilter('identity')}>Identity</SettingsButton
		>
		<SettingsButton
			variant="segment"
			role="tab"
			selected={editor.personaFilter === 'memory'}
			aria-selected={editor.personaFilter === 'memory'}
			onclick={() => editor.setPersonaFilter('memory')}>Memory</SettingsButton
		>
		<SettingsButton
			variant="segment"
			role="tab"
			selected={editor.personaFilter === 'agent'}
			aria-selected={editor.personaFilter === 'agent'}
			onclick={() => editor.setPersonaFilter('agent')}>Agent</SettingsButton
		>
	</div>
	{#if editor.personaFilter === 'identity'}
		<section class="persona-editor-panel settings-panel-frame" aria-label="Persona editor">
			<SettingsSection inline title={editor.personaEditorId ? 'Edit persona' : 'New persona'}>
				{#if editor.personaEditorError}
					<p class="persona-editor-error">{editor.personaEditorError}</p>
				{/if}
				<fieldset class="settings-fields" disabled={editor.personaEditorBusy}>
					<SettingsField label="Name">
						<input type="text" bind:value={editor.personaEditorName} />
					</SettingsField>
					<SettingsField label="Job">
						<input type="text" bind:value={editor.personaEditorJob} />
					</SettingsField>
					<SettingsField label="Default model">
						<select
							value={selected?.id ?? (requested ? 'unavailable' : '')}
							onchange={selectModel}
						>
							<option value="">Use global default</option>
							{#if requested && !selected}<option value="unavailable" disabled
									>{requested} (unavailable)</option
								>{/if}
							{#each modelStore.options as option (option.id)}<option
									value={option.id}>{modelLabel(option)}</option
								>{/each}
						</select>
					</SettingsField>
					<HeroGlowSection
						bind:appearance={editor.preferences.glow}
						onReset={editor.preferences.resetGlow}
					/>
					<SettingsField group label="Avatar">
						<div class="persona-editor-modes">
							<SettingsButton
								aria-pressed={editor.personaEditorAvatarMode === 'face'}
								onclick={() => editor.setPersonaAvatarMode('face')}
							>
								Face
							</SettingsButton>
							<SettingsButton
								aria-pressed={editor.personaEditorAvatarMode === 'image'}
								onclick={() => editor.setPersonaAvatarMode('image')}
							>
								Image
							</SettingsButton>
						</div>
						<div class="persona-editor-avatar-row">
							<span class="persona-editor-preview" aria-label="Avatar preview">
								<PersonaMark
									avatarSrc={editor.personaEditorAvatarDataUrl ?? ''}
									avatarToken={editor.personaEditorAvatarToken}
									seed={editor.personaEditorId ?? editor.personaEditorName}
									animated
									follow
								/>
							</span>
							<SettingsButton onclick={editor.shufflePersonaAvatar}
								>Shuffle</SettingsButton
							>
							<SettingsButton
								disabled={!editor.personaEditorCanUndo}
								onclick={editor.undoPersonaAvatar}>Undo</SettingsButton
							>
						</div>
						{#if editor.personaEditorAvatarMode === 'image'}
							<div class="persona-editor-avatar-row">
								{#if editor.personaEditorAvatarDataUrl}
									<img
										class="persona-editor-avatar-preview"
										src={editor.personaEditorAvatarDataUrl}
										alt=""
										width="64"
										height="64"
									/>
								{/if}
								<SettingsButton onclick={() => personaAvatarFileInput?.click()}>
									Choose image
								</SettingsButton>
								<input
									{@attach (input) => {
										personaAvatarFileInput = input;
									}}
									type="file"
									class="persona-editor-file-input"
									accept="image/png,image/jpeg,image/webp"
									onchange={editor.onPersonaAvatarFileChange}
								/>
							</div>
						{/if}
					</SettingsField>
					{#if editor.personaEditorAvatarMode === 'face'}
						<SettingsField group label="Shape">
							<div class="persona-editor-tiles">
								{#each FACE_SHAPES as shape (shape.id)}
									<SettingsButton
										variant="tile"
										aria-pressed={faceShape === shape.id}
										onclick={() => setFace(shape.id, faceColor)}
									>
										{shape.label}
									</SettingsButton>
								{/each}
							</div>
						</SettingsField>
						<SettingsField group label="Color">
							<div class="persona-editor-tiles">
								{#each FACE_COLORS as color (color.id)}
									<SettingsButton
										variant="tile"
										aria-pressed={faceColor === color.id}
										style={`--swatch: ${color.fill}`}
										onclick={() => setFace(faceShape, color.id)}
									>
										{color.label}
									</SettingsButton>
								{/each}
							</div>
						</SettingsField>
					{/if}
					{#if editor.personaEditorSoulStale}
						<div class="persona-editor-soul-stale" role="status">
							The live SOUL changed while this editor was open.
							<SettingsButton onclick={() => editor.reloadPersonaEditorSoul()}>
								Reload SOUL
							</SettingsButton>
						</div>
					{/if}
					<SettingsField label="SOUL.md content">
						<textarea rows="10" bind:value={editor.personaEditorSoul}></textarea>
					</SettingsField>
				</fieldset>
				{#if showSave || editor.personaEditorId}
					<div class="persona-editor-actions">
						{#if editor.personaEditorBuiltin}
							<SettingsButton
								disabled={editor.personaEditorBusy}
								onclick={editor.resetOpenBuiltinPersona}>Reset</SettingsButton
							>
						{:else if editor.personaEditorId}
							<SettingsButton
								variant="danger"
								disabled={editor.personaEditorBusy}
								onclick={editor.removeOpenPersona}>Delete</SettingsButton
							>
						{/if}
						{#if showSave}
							<SettingsButton
								variant="primary"
								disabled={editor.personaEditorBusy}
								onclick={editor.submitPersonaEditor}
							>
								{editor.personaEditorBusy ? 'Saving…' : 'Save persona'}
							</SettingsButton>
						{/if}
					</div>
				{/if}
			</SettingsSection>
		</section>
	{:else if editor.personaFilter === 'memory'}
		<section class="settings-panel-frame" aria-label="Persona memories">
			<SettingsMemoryLibrary panel={personaMemory} personaName={editor.personaEditorName} />
		</section>
	{:else}
		<section class="settings-panel-frame" aria-label="Persona Discord gateway">
			<SettingsSection
				inline
				title="Discord gateway"
				description="Only {editor.personaEditorName || 'this persona'}."
			>
				<fieldset class="settings-fields" disabled={editor.personaEditorBusy}>
					<div class="settings-row">
						<div class="settings-row-copy">
							<span class="settings-row-label">Run Discord gateway</span>
							<p class="settings-row-hint">
								Start this persona's Discord bot while CometMind is running.
							</p>
						</div>
						<SettingsToggle
							variant="standalone"
							label="Run Discord gateway"
							bind:checked={
								() => discord.enabled,
								(enabled) => editor.preferences.editDiscord({ enabled })
							}
						/>
					</div>
					<p class="settings-field-hint">
						Status: {editor.gatewayStatus || (discord.enabled ? 'Enabled' : 'Stopped')}
					</p>
					<SettingsField label="Bot Token">
						{#key editor.personaEditorId}
							<SecretInput
								value={discord.botToken}
								onchange={(botToken) =>
									editor.preferences.editDiscord({ botToken })}
								placeholder="Paste from Discord Developer Portal"
							/>
						{/key}
					</SettingsField>
					{#if isStoredSecret(discord.botToken)}
						<div>
							<SettingsButton
								variant="link"
								onclick={() => editor.preferences.editDiscord({ botToken: '' })}
								>Remove saved token</SettingsButton
							>
						</div>
					{/if}
					<SettingsField label="Default provider">
						<select
							value={discord.providerId}
							onchange={(e) => {
								const providerId = e.currentTarget.value;
								editor.preferences.editDiscord({
									providerId,
									modelId: discordModels(providerId)[0] ?? ''
								});
							}}
						>
							<option value="">Use global default</option>
							{#each discordProviders as providerId (providerId)}
								<option value={providerId}>{providerId}</option>
							{/each}
						</select>
					</SettingsField>
					<SettingsField label="Default model">
						<select
							value={discord.modelId}
							disabled={!discord.providerId}
							onchange={(e) =>
								editor.preferences.editDiscord({ modelId: e.currentTarget.value })}
						>
							{#each discordModels(discord.providerId) as modelId (modelId)}
								<option value={modelId}>{modelId}</option>
							{/each}
						</select>
					</SettingsField>
					<SettingsField label="Workspace path">
						<select
							value={discord.workspacePath}
							onchange={(e) =>
								editor.preferences.editDiscord({
									workspacePath: e.currentTarget.value
								})}
						>
							<option value="">Use default workspace</option>
							{#each workspacePaths as path (path)}
								<option value={path}>{path}</option>
							{/each}
						</select>
					</SettingsField>
					<SettingsField label="Allowed user IDs">
						<textarea
							value={editor.preferences.discordIdList('allowedUsers')}
							oninput={(e) =>
								editor.preferences.editDiscordIdList(
									'allowedUsers',
									e.currentTarget.value
								)}
							rows="3"
							spellcheck="false"
						></textarea>
					</SettingsField>
					<SettingsField label="Allowed channel IDs">
						<textarea
							value={editor.preferences.discordIdList('allowedChannels')}
							oninput={(e) =>
								editor.preferences.editDiscordIdList(
									'allowedChannels',
									e.currentTarget.value
								)}
							rows="3"
							spellcheck="false"
						></textarea>
					</SettingsField>
					<SettingsToggle
						label="Require @mention in server channels"
						bind:checked={
							() => discord.requireMention,
							(requireMention) => editor.preferences.editDiscord({ requireMention })
						}
					/>
				</fieldset>
			</SettingsSection>
		</section>
	{/if}
{/if}

<style>
	.soul-preview-overlay {
		position: fixed;
		inset: 0;
		z-index: 100;
		display: grid;
		place-items: center;
		padding: var(--space-24);
	}

	.soul-preview-panel {
		position: relative;
		z-index: 1;
		display: grid;
		grid-template-rows: auto minmax(0, 1fr);
		gap: var(--space-12);
		width: min(560px, 100%);
		max-height: min(640px, calc(100vh - 60px));
		overflow: hidden;
		padding: var(--space-16);
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-12);
		background: var(--surface-alpha-98);
		box-shadow: var(--shadow-card);
	}
	.persona-editor-panel {
		display: grid;
		gap: var(--space-14);
		min-width: 0;
	}

	.soul-preview-header {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--space-12);
	}

	.soul-preview-header h4 {
		margin: 0;
		font-size: 14px;
		font-weight: 650;
		color: var(--text-main);
	}

	.soul-preview-header-actions {
		display: flex;
		gap: var(--space-8);
	}

	.soul-preview-body {
		margin: 0;
		min-height: 0;
		max-height: min(520px, calc(100vh - 180px));
		overflow: auto;
		white-space: pre-wrap;
		word-break: break-word;
		font-family: ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace;
		font-size: 12px;
		line-height: 1.6;
		color: var(--text-main);
		background: var(--ink-alpha-3);
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-10);
		padding: var(--space-12);
	}

	.persona-editor-error {
		margin: 0;
		font-size: 12px;
		line-height: 1.45;
		color: var(--status-error);
		background: var(--status-error-bg);
		border: 1px solid var(--status-error-border);
		border-radius: var(--radius-10);
		padding: var(--space-8) var(--space-11);
	}

	.persona-editor-avatar-row {
		display: flex;
		align-items: center;
		gap: var(--space-12);
	}

	.persona-editor-modes,
	.persona-editor-tiles {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-6);
	}

	.persona-editor-preview,
	.persona-editor-avatar-row :global(.face),
	.persona-editor-avatar-row :global(.glyph) {
		width: 64px;
		height: 64px;
		flex-shrink: 0;
	}

	.persona-editor-avatar-preview {
		width: 64px;
		height: 64px;
		border-radius: var(--radius-pill);
		object-fit: cover;
		flex-shrink: 0;
	}

	.persona-editor-file-input {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		white-space: nowrap;
		border: 0;
	}

	.persona-editor-actions {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-8);
	}
</style>
