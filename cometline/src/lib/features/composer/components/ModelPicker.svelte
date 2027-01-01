<script lang="ts">
	import { tick, onDestroy } from 'svelte';
	import { fade, fly } from 'svelte/transition';
	import { Check, Sparkles, Star } from '@lucide/svelte';
	import { formatContextWindow } from '#lib/context-window.js';
	import ModelCapabilityIcons from '#lib/components/model/ModelCapabilityIcons.svelte';
	import { appToastStore } from '#lib/stores/app-toasts.svelte.js';
	import { foreground } from '#lib/stores/foreground.svelte.js';
	import { settingsStore } from '#lib/stores/settings.svelte.js';
	import { modelStore, type ModelOption } from '#lib/stores/model.svelte.js';

	let {
		avatar = false,
		onModelChange
	}: {
		avatar?: boolean;
		onModelChange?: (option: ModelOption) => void | Promise<void>;
	} = $props();

	let modelOpen = $state(false);
	let modelSearch = $state('');
	let modelSearchInput = $state<HTMLInputElement | null>(null);

	let groupedModelOptions = $derived.by(() => {
		const query = modelSearch.trim().toLowerCase();
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- local temporary inside $derived
		const groups = new Map<
			string,
			{
				providerId: string;
				providerName: string;
				providerMethod: string;
				options: ModelOption[];
			}
		>();
		for (const option of modelStore.options) {
			if (
				query &&
				!option.label.toLowerCase().includes(query) &&
				!option.modelId.toLowerCase().includes(query)
			) {
				continue;
			}
			const existing = groups.get(option.providerId);
			if (existing) {
				existing.options.push(option);
			} else {
				groups.set(option.providerId, {
					providerId: option.providerId,
					providerName: option.providerName,
					providerMethod: option.providerMethod,
					options: [option]
				});
			}
		}
		return [...groups.values()];
	});

	let trigger = $state<HTMLButtonElement>();
	let timer: ReturnType<typeof setTimeout>;
	onDestroy(() => clearTimeout(timer));

	function close() {
		clearTimeout(timer);
		modelOpen = false;
		modelSearch = '';
	}

	const preference = $derived(settingsStore.settings.app.personas.preferences?.[foreground.id]);

	async function setPersonaDefault(option: ModelOption | null) {
		try {
			await settingsStore.patchPersonaPreferences(
				foreground.id,
				{
					defaultModel: option
						? { providerId: option.providerId, modelId: option.modelId }
						: null
				},
				{ defaultModel: preference?.defaultModel ?? null }
			);
		} catch (err) {
			appToastStore.error(
				'Could not save default model',
				err instanceof Error ? err.message : ''
			);
		}
	}

	function selectModel(option: ModelOption) {
		if (avatar) void setPersonaDefault(option);
		else {
			modelStore.select(option);
			void onModelChange?.(option);
		}
		close();
	}

	async function toggleModelMenu() {
		clearTimeout(timer);
		if (!avatar && modelOpen) return close();
		modelOpen = true;
		await tick();
		modelSearchInput?.focus();
	}

	function placeMenu(node: HTMLElement) {
		if (!avatar || !trigger) return;
		node.showPopover();
		const rect = trigger.getBoundingClientRect();
		node.style.left = `${Math.max(8, Math.min(rect.right, window.innerWidth - node.offsetWidth - 8))}px`;
		node.style.top = `${Math.max(8, Math.min(rect.top, window.innerHeight - node.offsetHeight - 8))}px`;
		function dismiss() {
			if (!node.matches(':popover-open')) close();
		}
		node.addEventListener('toggle', dismiss);
		return { destroy: () => node.removeEventListener('toggle', dismiss) };
	}

	function closeModelMenu(e: FocusEvent) {
		const container = e.currentTarget as HTMLElement;
		if (!container.contains(e.relatedTarget as Node)) close();
	}
</script>

<div
	class="model-picker"
	class:avatar-picker={avatar}
	role="group"
	onfocusout={closeModelMenu}
	onpointerenter={() => {
		if (!avatar) return;
		clearTimeout(timer);
		if (!modelOpen) timer = setTimeout(() => (modelOpen = true), 250);
	}}
	onpointerleave={(event) => {
		if (!avatar) return;
		clearTimeout(timer);
		if (!event.currentTarget.contains(document.activeElement)) timer = setTimeout(close, 180);
	}}
>
	{#if avatar}
		<button
			type="button"
			bind:this={trigger}
			class="avatar-trigger"
			aria-label="Choose default model for this bot"
			aria-expanded={modelOpen}
			onclick={toggleModelMenu}
		></button>
	{:else}
		<button
			class="model-button"
			aria-label="Select model"
			aria-expanded={modelOpen}
			title={modelStore.options.length > 0
				? 'Select model for new chats'
				: 'Enable a model in Settings first'}
			disabled={modelStore.options.length === 0}
			onclick={toggleModelMenu}
		>
			<Sparkles size={14} stroke-width={1.8} />
			<span>{modelStore.selected?.label ?? 'No enabled models'}</span>
			<svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor" aria-hidden="true">
				<path d="M2 4l3 3 3-3H2z" />
			</svg>
		</button>
	{/if}
	{#if modelOpen}
		<div
			class="model-menu scrollbar-none"
			popover={avatar ? 'auto' : undefined}
			use:placeMenu
			transition:fly={{ y: 6, duration: avatar ? 0 : 120 }}
		>
			{#if avatar}
				<strong class="default-title">Default model for this bot</strong>
				<button
					class="model-option"
					onclick={() => {
						void setPersonaDefault(null);
						close();
					}}
				>
					<span class="model-check"
						>{#if !preference?.defaultModel && !preference?.legacyModelId}<Check
								size={14}
							/>{/if}</span
					>Use app default
				</button>
			{/if}
			<input
				class="model-search"
				bind:this={modelSearchInput}
				bind:value={modelSearch}
				placeholder="Search models..."
				spellcheck="false"
			/>
			{#each groupedModelOptions as group (group.providerId)}
				<div class="model-group" transition:fade={{ duration: 90 }}>
					<div class="model-group-heading">
						<strong>{group.providerName}</strong>
						<small>{group.providerMethod}</small>
					</div>
					{#each group.options as option (option.id)}
						{@const isDefault = option === modelStore.personaDefault}
						<div class="model-row">
							<button class="model-option" onclick={() => selectModel(option)}>
								<span class="model-check">
									{#if avatar ? isDefault : option === modelStore.selected}
										<Check size={14} stroke-width={2} />
									{/if}
								</span>
								<span class="model-option-copy">
									<strong>
										<span class="model-option-label">
											<span class="model-option-name" title={option.label}
												>{option.label}</span
											>
											<ModelCapabilityIcons
												modalities={option.inputModalities}
												known={option.visionKnown}
											/>
										</span>
										{#if option.context && option.context > 0}
											<span class="model-context-hint">
												· {formatContextWindow(option.context)} ctx
											</span>
										{/if}
									</strong>
									<small>{option.modelId}</small>
								</span>
							</button>
							{#if !avatar}
								{@const action = isDefault
									? 'Use app default'
									: `Set ${option.label} as default for this bot`}
								<button
									type="button"
									class="star"
									class:chosen={isDefault}
									aria-pressed={isDefault}
									aria-label={action}
									title={action}
									onclick={() => {
										void setPersonaDefault(isDefault ? null : option);
										close();
									}}
								>
									<Star size={15} fill={isDefault ? 'currentColor' : 'none'} />
								</button>
							{/if}
						</div>
					{/each}
				</div>
			{:else}
				<p class="model-empty">No enabled models match your search.</p>
			{/each}
		</div>
	{/if}
</div>

<style>
	.model-picker.avatar-picker,
	.avatar-trigger {
		position: absolute;
		inset: 0;
		max-width: none;
		border-radius: 50%;
	}
	.avatar-trigger,
	.star {
		border: none;
		background: transparent;
		cursor: pointer;
	}
	.avatar-picker .model-menu {
		position: fixed;
		inset: auto;
		margin: 0;
		width: min(320px, calc(100vw - 16px));
		max-height: min(320px, calc(100vh - 16px));
		text-align: left;
		color: var(--text-main);
		font-size: 12px;
	}
	.default-title {
		display: block;
		padding: 6px 8px;
	}
	.model-row {
		display: flex;
		align-items: center;
	}
	.model-row .model-option {
		min-width: 0;
		flex: 1;
	}
	.star {
		display: grid;
		place-items: center;
		padding: 8px;
		color: var(--text-soft);
		border-radius: 7px;
	}
	.star:hover,
	.star.chosen {
		color: var(--accent);
		background: var(--panel-bg);
	}

	.model-picker {
		position: relative;
		flex: 0 1 auto;
		min-width: 0;
		max-width: min(16rem, 58%);
	}

	.model-button {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		min-width: 0;
		max-width: 100%;
		padding: 5px 8px;
		border: none;
		border-radius: 7px;
		background: transparent;
		font-size: 13px;
		font-weight: 500;
		line-height: 1;
		color: var(--text-muted);
		white-space: nowrap;
		cursor: pointer;
	}

	.model-button span {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.model-button:hover:not(:disabled) {
		background: rgba(0, 0, 0, 0.04);
		color: var(--text-main);
	}

	.model-button:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}

	.model-button :global(svg) {
		flex-shrink: 0;
	}

	.model-menu {
		position: absolute;
		left: 0;
		bottom: calc(100% + 8px);
		z-index: 30;
		width: min(320px, calc(100vw - 48px));
		max-height: 280px;
		overflow: auto;
		padding: 8px;
		border: 1px solid var(--border-soft);
		border-radius: 14px;
		background: var(--panel-bg);
		box-shadow: var(--shadow-card);
	}

	.model-search {
		width: 100%;
		margin-bottom: 8px;
		border: 1px solid var(--border-soft);
		border-radius: 9px;
		background: var(--panel-bg);
		padding: 8px 10px;
		font: inherit;
		font-size: 12px;
		color: var(--text-main);
		outline: none;
	}

	.model-search:focus {
		border-color: rgba(0, 102, 204, 0.35);
		box-shadow: 0 0 0 3px rgba(0, 102, 204, 0.1);
	}

	.model-group + .model-group {
		margin-top: 8px;
		padding-top: 8px;
		border-top: 1px solid var(--border-soft);
	}

	.model-group-heading {
		display: flex;
		align-items: baseline;
		gap: 8px;
		padding: 4px 8px 6px;
	}

	.model-group-heading strong {
		font-size: 11px;
		font-weight: 700;
		color: var(--text-main);
	}

	.model-group-heading small {
		font-size: 10px;
		color: var(--text-soft);
		text-transform: uppercase;
	}

	.model-option {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 100%;
		padding: 8px;
		border: none;
		border-radius: 9px;
		background: transparent;
		text-align: left;
		cursor: pointer;
	}

	.model-option:hover {
		background: rgba(15, 23, 42, 0.06);
	}

	.model-check {
		display: grid;
		place-items: center;
		width: 16px;
		height: 16px;
		flex-shrink: 0;
		color: var(--accent);
	}

	.model-option-copy {
		display: flex;
		flex: 1 1 auto;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
		overflow: hidden;
	}

	.model-option-copy strong {
		display: inline-flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 4px;
		min-width: 0;
		max-width: 100%;
		font-size: 12px;
		font-weight: 600;
		color: var(--text-main);
	}

	.model-option-label {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		min-width: 0;
		max-width: 100%;
		overflow: hidden;
	}

	.model-option-name {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.model-context-hint {
		font-weight: 500;
		color: var(--text-soft);
	}

	.model-option-copy small {
		font-size: 10px;
		color: var(--text-soft);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.model-empty {
		margin: 0;
		padding: 10px 8px;
		font-size: 12px;
		color: var(--text-muted);
	}

	@container (max-width: 600px) {
		.model-picker {
			position: static;
		}

		.model-menu {
			left: 0;
			width: min(320px, 100%);
		}
	}
</style>
