<script lang="ts">
	import SettingsField from '../SettingsField.svelte';
	import SettingsSection from '../SettingsSection.svelte';
	import type { ProviderConfig } from '#lib/types.js';
	import { providerOptionLabel } from '#lib/features/settings/model-roles-panel-roles.js';

	let {
		title,
		description,
		providerLabel,
		modelLabel,
		hint,
		providers,
		providerId,
		modelId,
		models,
		onProviderChange,
		onModelChange
	}: {
		title: string;
		description: string;
		providerLabel: string;
		modelLabel: string;
		hint: string;
		providers: ProviderConfig[];
		providerId: string;
		modelId: string;
		models: string[];
		onProviderChange: (providerId: string) => void;
		onModelChange: (modelId: string) => void;
	} = $props();
</script>

<SettingsSection inline {title} {description}>
	<SettingsField label={providerLabel}>
		<select value={providerId} onchange={(e) => onProviderChange(e.currentTarget.value)}>
			<option value="">Use default model</option>
			{#each providers as provider (provider.id)}
				<option value={provider.id}>{providerOptionLabel(provider)}</option>
			{/each}
		</select>
	</SettingsField>
	{#if providerId}
		<SettingsField label={modelLabel}>
			<select
				value={modelId || models[0] || ''}
				onchange={(e) => onModelChange(e.currentTarget.value)}
			>
				{#each models as model (model)}
					<option value={model}>{model}</option>
				{/each}
			</select>
			<p class="settings-field-hint">{hint}</p>
		</SettingsField>
	{/if}
</SettingsSection>
