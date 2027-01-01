<script lang="ts">
	import HeroGlowSection from '../appearance/HeroGlowSection.svelte';
	import SettingsMemoryLibrary from '../memory/SettingsMemoryLibrary.svelte';
	import { createSettingsMemoryPanel } from '../../settings-memory-panel.svelte.js';
	import { modelStore } from '#lib/stores/model.svelte.js';
	import { modelLabel, overrideLabel, selectedOverride } from '../../persona-model';
	import { fade, fly } from 'svelte/transition';
	import SettingsToggle from '../SettingsToggle.svelte';
	import { loadWorkspacePaths } from '#lib/workspaces/load-workspace-paths.js';
	import type { PersonaDiscordGateway } from '#lib/types.js';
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
	const emptyDiscord = (): PersonaDiscordGateway => ({
		enabled: false,
		botToken: '',
		botTokenEnv: '',
		providerId: '',
		modelId: '',
		allowedUsers: [],
		allowedChannels: [],
		requireMention: true,
		workspacePath: ''
	});
	let discord = $state<PersonaDiscordGateway>(emptyDiscord());
	let workspacePaths = $state<string[]>([]);
	$effect(() => {
		void loadWorkspacePaths().then((result) => {
			workspacePaths = result.paths;
		});
	});
	let discordUsers = $state('');
	let discordChannels = $state('');
	$effect(() => {
		const saved = editor.preferences.values.discord ?? emptyDiscord();
		discord = {
			...saved,
			allowedUsers: [...saved.allowedUsers],
			allowedChannels: [...saved.allowedChannels]
		};
		discordUsers = saved.allowedUsers.join('\n');
		discordChannels = saved.allowedChannels.join('\n');
	});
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
					<button type="button" class="secondary" onclick={editor.copySoulPreview}>
						{editor.soulPreviewCopied ? 'Copied' : 'Copy'}
					</button>
					<button type="button" class="secondary" onclick={editor.closeSoulPreview}
						>Close</button
					>
				</div>
			</div>
			<pre class="soul-preview-body">{editor.soulPreviewText}</pre>
		</div>
	</div>
{/if}

{#if editor.personaEditorOpen}
	<div class="persona-filters" role="tablist" aria-label="Persona settings">
		<button
			type="button"
			role="tab"
			class:selected={editor.personaFilter === 'identity'}
			aria-selected={editor.personaFilter === 'identity'}
			onclick={() => editor.setPersonaFilter('identity')}>Identity</button
		>
		<button
			type="button"
			role="tab"
			class:selected={editor.personaFilter === 'memory'}
			aria-selected={editor.personaFilter === 'memory'}
			onclick={() => editor.setPersonaFilter('memory')}>Memory</button
		>
		<button
			type="button"
			role="tab"
			class:selected={editor.personaFilter === 'agent'}
			aria-selected={editor.personaFilter === 'agent'}
			onclick={() => editor.setPersonaFilter('agent')}>Agent</button
		>
	</div>
	{#if editor.personaFilter === 'identity'}
		<section class="persona-editor-panel settings-panel-frame" aria-label="Persona editor">
			<div class="settings-section">
				<div class="soul-preview-header">
					<h4>{editor.personaEditorId ? 'Edit persona' : 'New persona'}</h4>
				</div>
				{#if editor.personaEditorError}
					<p class="persona-editor-error">{editor.personaEditorError}</p>
				{/if}
				<fieldset class="settings-fields" disabled={editor.personaEditorBusy}>
					<label class="settings-field">
						<span>Name</span>
						<input type="text" bind:value={editor.personaEditorName} />
					</label>
					<label class="settings-field">
						<span>Job</span>
						<input type="text" bind:value={editor.personaEditorJob} />
					</label>
					<label class="settings-field">
						<span>Default model</span>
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
					</label>
					<HeroGlowSection
						bind:appearance={editor.preferences.glow}
						onReset={editor.preferences.resetGlow}
					/>
					<div class="settings-field">
						<span>Avatar</span>
						<div class="persona-editor-modes">
							<button
								type="button"
								class="secondary"
								aria-pressed={editor.personaEditorAvatarMode === 'face'}
								onclick={() => editor.setPersonaAvatarMode('face')}
							>
								Face
							</button>
							<button
								type="button"
								class="secondary"
								aria-pressed={editor.personaEditorAvatarMode === 'image'}
								onclick={() => editor.setPersonaAvatarMode('image')}
							>
								Image
							</button>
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
							<button
								type="button"
								class="secondary"
								onclick={editor.shufflePersonaAvatar}>Shuffle</button
							>
							<button
								type="button"
								class="secondary"
								disabled={!editor.personaEditorCanUndo}
								onclick={editor.undoPersonaAvatar}>Undo</button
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
								<button
									type="button"
									class="secondary"
									onclick={() => personaAvatarFileInput?.click()}
								>
									Choose image
								</button>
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
					</div>
					{#if editor.personaEditorAvatarMode === 'face'}
						<div class="settings-field">
							<span id="persona-editor-shape">Shape</span>
							<div
								class="persona-editor-tiles"
								role="group"
								aria-labelledby="persona-editor-shape"
							>
								{#each FACE_SHAPES as shape (shape.id)}
									<button
										type="button"
										aria-pressed={faceShape === shape.id}
										onclick={() => setFace(shape.id, faceColor)}
									>
										{shape.label}
									</button>
								{/each}
							</div>
						</div>
						<div class="settings-field">
							<span id="persona-editor-color">Color</span>
							<div
								class="persona-editor-tiles"
								role="group"
								aria-labelledby="persona-editor-color"
							>
								{#each FACE_COLORS as color (color.id)}
									<button
										type="button"
										aria-pressed={faceColor === color.id}
										style:--swatch={color.fill}
										onclick={() => setFace(faceShape, color.id)}
									>
										{color.label}
									</button>
								{/each}
							</div>
						</div>
					{/if}
					{#if editor.personaEditorSoulStale}
						<div class="persona-editor-soul-stale" role="status">
							The live SOUL changed while this editor was open.
							<button
								type="button"
								class="secondary"
								onclick={() => editor.reloadPersonaEditorSoul()}
							>
								Reload SOUL
							</button>
						</div>
					{/if}
					<label class="settings-field">
						<span>SOUL.md content</span>
						<textarea rows="10" bind:value={editor.personaEditorSoul}></textarea>
					</label>
				</fieldset>
				{#if showSave || editor.personaEditorBuiltin}
					<div class="persona-editor-actions">
						{#if editor.personaEditorBuiltin}
							<button
								type="button"
								class="secondary"
								disabled={editor.personaEditorBusy}
								onclick={editor.resetOpenBuiltinPersona}>Reset</button
							>
						{/if}
						{#if showSave}
							<button
								type="button"
								class="primary"
								disabled={editor.personaEditorBusy}
								onclick={editor.submitPersonaEditor}
							>
								{editor.personaEditorBusy ? 'Saving…' : 'Save persona'}
							</button>
						{/if}
					</div>
				{/if}
			</div>
		</section>
	{:else if editor.personaFilter === 'memory'}
		<section class="settings-panel-frame" aria-label="Persona memories">
			<SettingsMemoryLibrary panel={personaMemory} personaName={editor.personaEditorName} />
		</section>
	{:else}
		<section class="settings-panel-frame" aria-label="Persona Discord gateway">
			<div class="settings-section">
				<div class="settings-section-heading">
					<h3>Discord gateway</h3>
					<p>Only {editor.personaEditorName || 'this persona'}.</p>
				</div>
				<div class="settings-row">
					<div class="settings-row-copy">
						<span class="settings-row-label">Run Discord gateway</span>
						<p class="settings-row-hint">
							Start this persona's Discord bot while this app is running.
						</p>
					</div>
					<SettingsToggle label="Run Discord gateway" bind:checked={discord.enabled} />
				</div>
				<p class="settings-field-hint">Status: {discord.enabled ? 'Enabled' : 'Stopped'}</p>
				<label class="settings-field">
					<span>Bot Token</span>
					<input
						type="password"
						bind:value={discord.botToken}
						placeholder="Paste from Discord Developer Portal"
						spellcheck="false"
						autocomplete="off"
					/>
				</label>
				<label class="settings-field">
					<span>Default provider</span>
					<select bind:value={discord.providerId}>
						{#each modelStore.options as option (option.id)}
							<option value={option.providerId}>{option.providerId}</option>
						{/each}
					</select>
				</label>
				<label class="settings-field">
					<span>Default model</span>
					<select bind:value={discord.modelId}>
						{#each modelStore.options.filter((option) => option.providerId === discord.providerId) as option (option.id)}
							<option value={option.modelId}>{option.modelId}</option>
						{/each}
					</select>
				</label>
				<label class="settings-field">
					<span>Workspace path</span>
					<select bind:value={discord.workspacePath}>
						<option value="">Select a workspace</option>
						{#each workspacePaths as path (path)}
							<option value={path}>{path}</option>
						{/each}
					</select>
				</label>
				<label class="settings-field">
					<span>Allowed user IDs</span>
					<textarea bind:value={discordUsers} rows="3" spellcheck="false"></textarea>
				</label>
				<label class="settings-field">
					<span>Allowed channel IDs</span>
					<textarea bind:value={discordChannels} rows="3" spellcheck="false"></textarea>
				</label>
				<label class="checkbox-row">
					<input type="checkbox" bind:checked={discord.requireMention} />
					<span>Require @mention in server channels</span>
				</label>
			</div>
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
		padding: 24px;
	}

	.soul-preview-scrim {
		position: absolute;
		inset: 0;
		border: none;
		background: rgba(15, 23, 42, 0.18);
		cursor: pointer;
	}

	.soul-preview-panel {
		position: relative;
		z-index: 1;
		display: grid;
		grid-template-rows: auto minmax(0, 1fr);
		gap: 12px;
		width: min(560px, 100%);
		max-height: min(640px, calc(100vh - 60px));
		overflow: hidden;
		padding: 16px;
		border: 1px solid var(--border-soft);
		border-radius: 12px;
		background: rgba(255, 255, 255, 0.98);
		box-shadow: var(--shadow-card);
	}

	fieldset.settings-fields {
		border: 0;
		min-width: 0;
		margin: 0;
		padding: 0;
	}
	.persona-editor-panel {
		display: grid;
		gap: 14px;
		min-width: 0;
	}

	.persona-editor-panel .settings-fields {
		display: grid;
		gap: 12px;
	}

	.soul-preview-header {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px;
	}

	.soul-preview-header h4 {
		margin: 0;
		font-size: 14px;
		font-weight: 650;
		color: var(--text-main);
	}

	.soul-preview-header-actions {
		display: flex;
		gap: 8px;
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
		background: rgba(15, 23, 42, 0.03);
		border: 1px solid var(--border-soft);
		border-radius: 10px;
		padding: 12px;
	}

	.persona-editor-error {
		margin: 0;
		font-size: 12px;
		line-height: 1.45;
		color: var(--status-error);
		background: var(--status-error-bg);
		border: 1px solid var(--status-error-border);
		border-radius: 10px;
		padding: 8px 11px;
	}

	.persona-editor-avatar-row {
		display: flex;
		align-items: center;
		gap: 12px;
	}

	.checkbox-row {
		flex-direction: row;
		align-items: center;
		gap: 8px;
	}

	.checkbox-row input {
		width: auto;
		margin: 0;
		padding: 0;
		border: 0;
		background: transparent;
		box-shadow: none;
	}

	.persona-filters {
		display: flex;
		gap: 6px;
		width: fit-content;
		padding: 4px;
		border-radius: 12px;
		background: rgba(15, 23, 42, 0.05);
	}

	.persona-filters button {
		border: 0;
		border-radius: 9px;
		background: transparent;
		padding: 6px 12px;
		font: inherit;
		font-size: 13px;
		font-weight: 650;
		color: color-mix(in srgb, var(--text-main) 62%, transparent);
		cursor: pointer;
	}

	.persona-filters button.selected {
		background: white;
		color: var(--text-main);
		box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
	}

	.persona-editor-modes,
	.persona-editor-tiles {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}

	.persona-editor-tiles button {
		border: 1px solid var(--border-soft);
		background: var(--panel-bg);
		color: var(--text-main);
		border-radius: 999px;
		padding: 4px 10px;
		font-size: 12px;
		cursor: pointer;
	}

	.persona-editor-tiles button[aria-pressed='true'] {
		border-color: var(--swatch, var(--accent));
		background: color-mix(in srgb, var(--swatch, var(--accent)) 18%, transparent);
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
		border-radius: 999px;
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
		gap: 8px;
	}
</style>
