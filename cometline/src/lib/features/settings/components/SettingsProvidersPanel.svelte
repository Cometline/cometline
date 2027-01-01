<script lang="ts">
	import SettingsToggle from './SettingsToggle.svelte';
	import SettingsButton from './SettingsButton.svelte';
	import { Plus, Trash2 } from '@lucide/svelte';
	import type { ProviderConfig, ProviderMethod } from '#lib/types.js';
	import ProviderCard from './ProviderCard.svelte';
	import ProviderConnectionFields from './providers/ProviderConnectionFields.svelte';
	import ProviderModelSection from './providers/ProviderModelSection.svelte';

	const METHOD_LABELS: Record<ProviderMethod, string> = {
		openai: 'OpenAI',
		anthropic: 'Anthropic',
		'opencode-go': 'OpenCode Go',
		codex: 'ChatGPT Codex',
		xai: 'xAI Grok Subscription',
		ollama: 'Ollama Local',
		'openai-compatible': 'Advanced / Custom endpoint'
	};

	const DEFAULT_PROVIDER_IDS = new Set([
		'anthropic',
		'openai',
		'opencode-go',
		'codex',
		'xai',
		'ollama',
		'openai-compatible'
	]);

	type CodexAuthStatus = {
		authenticated: boolean;
		authPath: string;
		accountID?: string;
		error?: string;
	};
	type XaiAuthStatus = {
		authenticated: boolean;
		authPath: string;
		error?: string;
	};

	let {
		providers,
		selectedProviderId = $bindable(''),
		modelSearch = $bindable(''),
		enabledProviderCount,
		filteredModels,
		selectedProvider,
		codexAuthStatus,
		checkingCodexAuth = false,
		startingCodexLogin = false,
		xaiAuthStatus,
		checkingXaiAuth = false,
		startingXaiLogin = false,
		onAddProvider,
		onRemoveProvider,
		onToggleProvider,
		onUpdateSelected,
		onSetMethod,
		onAddModel,
		onRemoveModel,
		onFetchModels,
		onToggleModel,
		onStartCodexLogin,
		onRefreshCodexAuth,
		onStartXaiLogin,
		onRefreshXaiAuth
	}: {
		providers: ProviderConfig[];
		selectedProviderId?: string;
		modelSearch?: string;
		enabledProviderCount: number;
		filteredModels: string[];
		selectedProvider: ProviderConfig | undefined;
		codexAuthStatus?: CodexAuthStatus;
		checkingCodexAuth?: boolean;
		startingCodexLogin?: boolean;
		xaiAuthStatus?: XaiAuthStatus;
		checkingXaiAuth?: boolean;
		startingXaiLogin?: boolean;
		onAddProvider: () => void;
		onRemoveProvider: (id: string) => void;
		onToggleProvider: (id: string) => void;
		onUpdateSelected: (patch: Partial<ProviderConfig>) => void;
		onSetMethod: (method: ProviderMethod) => void;
		onAddModel: (model: string) => void;
		onRemoveModel: (model: string) => void;
		onFetchModels: () => void;
		onToggleModel: (model: string) => void;
		onStartCodexLogin: () => void;
		onRefreshCodexAuth: () => void;
		onStartXaiLogin: () => void;
		onRefreshXaiAuth: () => void;
	} = $props();
</script>

<div class="provider-shell settings-panel-frame">
	<aside class="provider-sidebar">
		<div class="provider-sidebar-title">
			<span>{enabledProviderCount} enabled</span>
			<SettingsButton
				variant="icon"
				class="icon-button inline"
				aria-label="Add provider"
				onclick={onAddProvider}
			>
				<Plus size={15} />
			</SettingsButton>
		</div>

		<div class="provider-list scrollbar-none">
			{#each providers as provider (provider.id)}
				<ProviderCard
					name={provider.name}
					method={provider.method}
					selected={selectedProviderId === provider.id}
					enabled={provider.enabled}
					onclick={() => {
						selectedProviderId = provider.id;
						modelSearch = '';
					}}
				/>
			{:else}
				<p class="empty-providers">No providers configured.</p>
			{/each}
		</div>
	</aside>

	{#if selectedProvider}
		<section class="provider-detail scrollbar-none">
			<div class="detail-heading">
				<div>
					<h3>{selectedProvider.name}</h3>
					<p>
						{METHOD_LABELS[selectedProvider.method]} · {selectedProvider.enabledModels
							.length}
						enabled models
					</p>
				</div>
				<div class="detail-actions">
					{#if !DEFAULT_PROVIDER_IDS.has(selectedProvider.id)}
						<SettingsButton
							variant="danger"
							aria-label="Delete provider"
							onclick={() => onRemoveProvider(selectedProvider.id)}
						>
							<Trash2 size={14} />
						</SettingsButton>
					{/if}
					<SettingsToggle
						variant="standalone"
						label={`${selectedProvider.enabled ? 'Disable' : 'Enable'} ${selectedProvider.name}`}
						checked={selectedProvider.enabled}
						title={`${selectedProvider.enabled ? 'Disable' : 'Enable'} ${selectedProvider.name}`}
						onclick={() => onToggleProvider(selectedProvider.id)}
					/>
				</div>
			</div>

			<ProviderConnectionFields
				provider={selectedProvider}
				{codexAuthStatus}
				{checkingCodexAuth}
				{startingCodexLogin}
				{xaiAuthStatus}
				{checkingXaiAuth}
				{startingXaiLogin}
				onUpdate={onUpdateSelected}
				{onSetMethod}
				{onStartCodexLogin}
				{onRefreshCodexAuth}
				{onStartXaiLogin}
				{onRefreshXaiAuth}
			/>

			<ProviderModelSection
				provider={selectedProvider}
				bind:modelSearch
				{filteredModels}
				xaiAuthenticated={Boolean(xaiAuthStatus?.authenticated)}
				onUpdate={onUpdateSelected}
				{onAddModel}
				{onRemoveModel}
				{onFetchModels}
				{onToggleModel}
			/>
		</section>
	{/if}
</div>

<style>
	.provider-shell {
		display: grid;
		grid-template-columns: minmax(0, 220px) minmax(0, 1fr);
		grid-template-rows: minmax(0, 1fr);
		gap: var(--space-14);
		height: min(640px, calc(100vh - 220px));
		min-height: 0;
		overflow: hidden;
	}

	.provider-sidebar {
		display: flex;
		flex-direction: column;
		gap: var(--space-10);
		height: 100%;
		min-height: 0;
		overflow: hidden;
		padding-right: var(--space-12);
		border-right: 1px solid var(--border-soft);
	}

	.provider-sidebar-title {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-8);
		font-size: 12px;
		font-weight: 600;
		color: var(--text-muted);
	}

	.provider-list {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: var(--space-6);
		min-height: 0;
		overflow-x: hidden;
		overflow-y: auto;
		padding-right: var(--space-4);
		scrollbar-gutter: stable;
	}

	.provider-detail {
		height: 100%;
		min-width: 0;
		min-height: 0;
		overflow-x: hidden;
		overflow-y: auto;
		padding-right: var(--space-6);
		scrollbar-gutter: stable;
	}

	.detail-heading {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--space-12);
		margin-bottom: var(--space-14);
	}

	.detail-heading h3 {
		margin: 0;
		font-size: 16px;
	}

	.detail-heading p {
		margin: var(--space-4) 0 0;
		font-size: 12px;
		color: var(--text-muted);
	}

	.detail-actions {
		display: flex;
		align-items: center;
		gap: var(--space-8);
	}

	.empty-providers {
		padding: var(--space-12);
		font-size: 12px;
		color: var(--text-muted);
	}
</style>
