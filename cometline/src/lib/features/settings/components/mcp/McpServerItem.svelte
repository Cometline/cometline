<script lang="ts">
	import SettingsToggle from '../SettingsToggle.svelte';
	import SettingsButton from '../SettingsButton.svelte';
	import { ChevronDown, ChevronRight, KeyRound, Pencil, Trash2 } from '@lucide/svelte';
	import McpServerEditor from './McpServerEditor.svelte';
	import McpToolToggles from './McpToolToggles.svelte';
	import type { MCPServerConfig } from '#lib/cometmind-settings.js';
	import type { McpServerStatus } from '#lib/client/cometmind.js';
	import type { McpPanelController } from '#lib/features/settings/mcp-panel-controller.svelte.js';
	import {
		canOAuthFromRow,
		connectionSummary,
		displayError,
		statusClass,
		statusLabel
	} from '#lib/features/settings/mcp-panel-format.js';

	let {
		server,
		status,
		expanded,
		editing = false,
		mcpEnabled,
		controller
	}: {
		server: MCPServerConfig;
		status: McpServerStatus | undefined;
		expanded: boolean;
		editing?: boolean;
		mcpEnabled: boolean;
		controller: McpPanelController;
	} = $props();

	const oauthBusy = $derived(controller.rowBusy[server.id] === 'oauth');
	const showOAuth = $derived(canOAuthFromRow(server));
	const signedIn = $derived(Boolean(status?.oauth_connected));
</script>

<div class="mcp-server-item" class:expanded>
	<div class="mcp-server-row-wrap">
		<button
			type="button"
			class="mcp-server-row"
			aria-expanded={expanded}
			onclick={() => controller.toggleExpanded(server.id)}
		>
			<span class="row-chevron" aria-hidden="true">
				{#if expanded}
					<ChevronDown size={16} strokeWidth={2} />
				{:else}
					<ChevronRight size={16} strokeWidth={2} />
				{/if}
			</span>
			<span class="row-main">
				<span class="row-title">
					<strong>{server.name}</strong>
					<span class="status-badge {statusClass(status, server, mcpEnabled)}">
						{statusLabel(status, server, mcpEnabled)}
						{#if status?.tool_count}
							· {status.tool_count} tools
						{/if}
					</span>
				</span>
				<span class="row-summary">{connectionSummary(server)}</span>
			</span>
		</button>
		<div class="mcp-server-actions">
			<SettingsToggle
				variant="compact"
				label={server.enabled ? `Disable ${server.name}` : `Enable ${server.name}`}
				checked={server.enabled}
				title={server.enabled ? 'Server on' : 'Server off'}
				onclick={(e) => {
					e.stopPropagation();
					controller.updateServer(server.id, { enabled: !server.enabled });
				}}
			/>
			{#if showOAuth}
				<SettingsButton
					variant="icon"
					class="row-oauth"
					disabled={controller.isRowBusy(server.id)}
					aria-label={signedIn
						? `Re-authorize ${server.name}`
						: `Connect ${server.name} with OAuth`}
					title={signedIn ? 'Re-authorize' : 'Connect with OAuth'}
					onclick={(e) => {
						e.stopPropagation();
						void controller.connectOAuth(server);
					}}
				>
					<KeyRound size={14} />
					<span>{oauthBusy ? 'Connecting…' : signedIn ? 'Re-auth' : 'Connect'}</span>
				</SettingsButton>
			{/if}
			<SettingsButton
				variant="icon"
				class="row-edit"
				selected={editing}
				aria-pressed={editing}
				aria-label={editing ? `Close ${server.name} editor` : `Edit ${server.name}`}
				title={editing ? 'Close editor' : 'Edit connection'}
				onclick={(e) => {
					e.stopPropagation();
					controller.toggleEditing(server.id);
				}}
			>
				<Pencil size={14} />
			</SettingsButton>
			<SettingsButton
				variant="icon"
				class="row-remove"
				aria-label={`Remove ${server.name}`}
				title="Remove server"
				onclick={(e) => {
					e.stopPropagation();
					controller.removeServer(server.id);
				}}
			>
				<Trash2 size={14} />
			</SettingsButton>
		</div>
	</div>

	{#if displayError(status) && !expanded}
		<p class="row-error">{displayError(status)}</p>
	{/if}

	{#if editing}
		<McpServerEditor {server} {status} {mcpEnabled} {controller} />
	{:else if expanded}
		<McpToolToggles {server} {controller} />
	{/if}
</div>

<style>
	.mcp-server-item {
		border-bottom: 1px solid var(--shadow-alpha-6);
	}

	.mcp-server-item:last-child {
		border-bottom: 0;
	}

	.mcp-server-row-wrap {
		display: grid;
		grid-template-columns: 1fr auto;
		align-items: center;
		gap: var(--space-8);
		padding: var(--space-10) var(--space-11);
	}

	.mcp-server-actions {
		display: inline-flex;
		align-items: center;
		gap: var(--space-6);
		flex-shrink: 0;
	}

	.mcp-server-row-wrap:hover {
		background: var(--ink-alpha-6);
	}

	.mcp-server-item.expanded .mcp-server-row-wrap {
		background: var(--ink-alpha-4);
	}

	.row-chevron {
		display: flex;
		color: var(--text-muted);
	}

	.row-main {
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}

	.row-title {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-8);
	}

	.row-title strong {
		font-size: 13px;
	}

	.row-summary {
		font-size: 11px;
		color: var(--text-muted);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.row-error {
		margin: 0;
		padding: 0 var(--space-11) var(--space-8) var(--space-37);
		font-size: 11px;
		color: var(--status-error);
	}

	.status-badge {
		display: inline-block;
		padding: var(--space-1) var(--space-8);
		border-radius: var(--radius-pill);
		font-size: 10px;
		font-weight: 650;
		text-transform: capitalize;
		background: var(--ink-alpha-6);
		color: var(--text-muted);
	}

	.status-badge.connected {
		background: var(--forest-alpha-12);
		color: var(--color-2f6f4f);
	}

	.status-badge.error {
		background: var(--error-alpha-12);
		color: var(--status-error);
	}

	.status-badge.pending {
		background: var(--amber-alpha-14);
		color: var(--color-8a5a10);
	}
</style>
