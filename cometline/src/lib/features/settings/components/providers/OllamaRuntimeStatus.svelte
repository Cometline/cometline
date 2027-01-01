<script lang="ts">
	import { ExternalLink, LoaderCircle, RefreshCw } from '@lucide/svelte';
	import { openOllamaDownloadPage, type OllamaHealthResult } from '#lib/ollama/client.js';
	import { currentRuntimePlatform } from '#lib/platform.js';
	import SettingsButton from '../SettingsButton.svelte';

	let {
		health,
		checking,
		onRefresh
	}: {
		health: OllamaHealthResult | null;
		checking: boolean;
		onRefresh: () => void;
	} = $props();

	const isMac = currentRuntimePlatform() === 'mac';
</script>

<div class="field-note" class:ok={Boolean(health?.ok)} class:bad={Boolean(health && !health.ok)}>
	<span>Local runtime</span>
	<p class="status-line">
		{#if !health}
			Checking Ollama…
		{:else if health.ok}
			Ollama is ready{health.version ? ` (v${health.version})` : ''}. Connected to
			<code>{health.baseURL}</code>.
		{:else}
			Ollama is not installed or not running. Install Ollama, {isMac
				? 'launch it once'
				: 'start it (`ollama serve` or `systemctl start ollama`)'}, then click Check again.
		{/if}
	</p>
	<div class="inline-actions">
		<SettingsButton variant="secondary" disabled={checking} onclick={onRefresh}>
			{#if checking}
				<LoaderCircle size={14} class="spin" />
			{:else}
				<RefreshCw size={14} />
			{/if}
			Check again
		</SettingsButton>
		{#if !health?.ok}
			<SettingsButton variant="secondary" onclick={() => void openOllamaDownloadPage()}>
				<ExternalLink size={14} />
				Install Ollama
			</SettingsButton>
		{/if}
	</div>
</div>

<style>
	.field-note {
		display: grid;
		gap: var(--space-6);
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-11);
		background: var(--surface-alpha-55);
		padding: var(--space-10) var(--space-11);
		font-size: 12px;
		color: var(--text-muted);
	}

	.field-note > span:first-child {
		font-weight: 700;
		color: var(--text-main);
	}

	.field-note p {
		max-width: 640px;
		font-weight: 500;
		line-height: 1.45;
		margin: 0;
	}

	.field-note.ok .status-line {
		color: var(--status-success);
		font-weight: 650;
	}

	.field-note.bad {
		border-color: var(--status-error-border);
		background: var(--status-error-bg);
	}

	.inline-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
		padding-top: var(--space-2);
	}
</style>
