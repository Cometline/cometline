<script lang="ts">
	import SettingsToggle from '../SettingsToggle.svelte';
	import SettingsSearchField from '../SettingsSearchField.svelte';
	import type { MCPServerConfig } from '#lib/cometmind-settings.js';
	import type { McpPanelController } from '#lib/features/settings/mcp-panel-controller.svelte.js';
	import {
		isToolAllowed,
		toolExposeMode,
		toolMatchesQuery
	} from '#lib/features/settings/mcp-panel-format.js';

	let {
		server,
		controller
	}: {
		server: MCPServerConfig;
		controller: McpPanelController;
	} = $props();

	let query = $state('');

	const tools = $derived(controller.knownToolsFor(server));
	const visible = $derived(tools.filter((tool) => toolMatchesQuery(tool, query)));
	const allOpen = $derived(toolExposeMode(server.allowedTools) === 'all');
</script>

<div class="tool-panel">
	<div class="tool-heading">
		<span>Allowed tools</span>
		<p>Turn tools off to hide them from the agent. All on (the default) exposes every tool.</p>
	</div>
	{#if tools.length > 0}
		<div class="tool-toolbar">
			<SettingsSearchField
				compact
				label={`Filter tools for ${server.name}`}
				placeholder="Filter tools…"
				bind:value={query}
			/>
			<SettingsToggle
				variant="inline-checkbox"
				label={allOpen ? 'All on' : 'All off'}
				accessibleLabel={allOpen ? 'Turn all tools off' : 'Turn all tools on'}
				checked={allOpen}
				onclick={() => controller.setAllTools(server.id, !allOpen)}
			/>
		</div>
	{/if}

	<div class="tool-toggles">
		{#each visible as tool (tool.name)}
			<SettingsToggle
				variant="checkbox"
				label={tool.name}
				description={tool.description}
				checked={isToolAllowed(server, tool.name)}
				onclick={() => controller.toggleTool(server.id, tool.name)}
			/>
		{:else}
			<p class="settings-field-hint">
				{#if tools.length === 0}
					No tools discovered yet. Save settings, then use Test connection to load this
					server's tools — they'll appear here as toggles.
				{:else}
					No tools match “{query.trim()}”.
				{/if}
			</p>
		{/each}
	</div>
</div>

<style>
	.tool-heading {
		display: grid;
		gap: var(--space-4);
	}

	.tool-heading span {
		font-size: 12px;
		font-weight: 650;
		color: var(--text-main);
	}

	.tool-heading p {
		margin: 0;
		font-size: 11px;
		line-height: 1.45;
		color: var(--text-soft);
	}

	.tool-panel {
		display: flex;
		flex-direction: column;
		gap: var(--space-10);
		margin: var(--space-2) var(--space-14) var(--space-14);
		padding: var(--space-12);
		border: 1px solid var(--shadow-alpha-6);
		border-radius: var(--radius-12);
		background: var(--surface-alpha-45);
	}

	.tool-toolbar {
		display: flex;
		align-items: center;
		gap: var(--space-8);
	}

	.tool-toggles {
		display: flex;
		flex-direction: column;
		gap: 0;
		height: 280px;
		border: 1px solid var(--shadow-alpha-8);
		border-radius: var(--radius-10);
		background: var(--surface-alpha-80);
		overflow-x: hidden;
		overflow-y: auto;
	}
</style>
