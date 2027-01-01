<script lang="ts">
	import SettingsSection from './SettingsSection.svelte';
	import SettingsButton from './SettingsButton.svelte';
	import SettingsMCPPanel from './SettingsMCPPanel.svelte';
	import type { CometMindMCPSettings, MCPServerConfig } from '#lib/cometmind-settings.js';
	import { listMcpServers, startMcpOAuth } from '#lib/client/cometmind.js';
	import type { McpServerStatus } from '#lib/generated/cometmind-api/index.js';
	import {
		cachedConnectorCatalog,
		connectorServerConfig,
		defaultConnectorServerId,
		loadConnectorCatalog,
		type DefaultConnector
	} from '#lib/features/settings/default-connectors.js';
	import {
		getCstackPack,
		updateCstackPack,
		type CstackPackStatus
	} from '#lib/client/cometmind.js';

	let {
		mcp = $bindable(),
		onPersistBeforeRuntimeAction
	}: {
		mcp: CometMindMCPSettings;
		onPersistBeforeRuntimeAction?: (overrides?: { mcp: CometMindMCPSettings }) => Promise<void>;
	} = $props();

	let mcpPanel = $state<SettingsMCPPanel | undefined>();
	let connectors = $state<DefaultConnector[]>(cachedConnectorCatalog());
	let catalogError = $state('');
	let connectError = $state('');
	let connectingId = $state('');
	let serverStatuses = $state<McpServerStatus[]>([]);
	let cstackPack = $state<CstackPackStatus | null>(null);
	let cstackError = $state('');
	let updatingCstack = $state(false);

	$effect(() => {
		let active = true;
		loadConnectorCatalog()
			.then((loaded) => {
				if (active) {
					connectors = loaded;
					catalogError = '';
				}
			})
			.catch(() => {
				if (active && connectors.length === 0) {
					catalogError = 'The connector catalog could not be loaded.';
				}
			});
		return () => {
			active = false;
		};
	});

	$effect(() => {
		let active = true;
		getCstackPack(true)
			.then((status) => {
				if (active) {
					cstackPack = status;
					cstackError = '';
				}
			})
			.catch(() => {
				if (active) cstackError = 'Cstack status could not be loaded.';
			});
		return () => {
			active = false;
		};
	});

	async function updateCstack() {
		updatingCstack = true;
		cstackError = '';
		try {
			cstackPack = await updateCstackPack();
		} catch {
			cstackError = 'Cstack could not be updated.';
			cstackPack = await getCstackPack().catch(() => cstackPack);
		} finally {
			updatingCstack = false;
		}
	}

	function cstackSourceLabel(status: CstackPackStatus | null): string {
		if (!status) return 'Checking…';
		if (status.source === 'remote') {
			return `Version ${status.installed_version} from cometline-cstack.`;
		}
		const date = status.bundled_date.slice(0, 10);
		return `Version ${status.installed_version}, the copy shipped with the app (${date}).`;
	}

	function cstackKeptLabel(count: number): string {
		const files = count === 1 ? 'file' : 'files';
		return `Kept your edits in ${count} ${files}. The latest version is saved next to each as .new.`;
	}

	function cstackFetchLabel(status: CstackPackStatus | null): string {
		if (!status) return '';
		if (status.last_fetch_error)
			return 'The last update check failed. The installed files stay in use.';
		if (status.update_available) return 'New version is available.';
		if (status.remote_version) return 'Up to date.';
		return '';
	}

	$effect(() => {
		let active = true;
		listMcpServers()
			.then((servers) => {
				if (active) serverStatuses = servers;
			})
			.catch(() => {
				if (active) serverStatuses = [];
			});
		return () => {
			active = false;
		};
	});

	const configuredIds = $derived(new Set((mcp.servers ?? []).map((server) => server.id)));

	function isLive(connector: DefaultConnector): boolean {
		return (
			serverStatuses.find((server) => server.id === defaultConnectorServerId(connector.id))
				?.status === 'connected'
		);
	}

	function isConnected(connector: DefaultConnector): boolean {
		return configuredIds.has(defaultConnectorServerId(connector.id));
	}

	function isUnavailable(connector: DefaultConnector): boolean {
		return connector.available === false || connector.modes.length === 0;
	}

	function needsOAuth(connector: DefaultConnector): boolean {
		const auth = connector.modes[0]?.auth;
		return auth === 'oauth-or-token' || auth === 'token';
	}

	async function connect(connector: DefaultConnector) {
		if (isUnavailable(connector) || isConnected(connector) || connectingId) return;
		const server = connectorServerConfig(connector);
		connectingId = connector.id;
		connectError = '';
		mcp = {
			...mcp,
			enabled: true,
			servers: [...(mcp.servers ?? []), server]
		};
		if (!needsOAuth(connector)) {
			connectingId = '';
			return;
		}
		try {
			await onPersistBeforeRuntimeAction?.({ mcp });
			const result = await startMcpOAuth(server.id);
			if (result?.connected === false) {
				connectError =
					result.error_hint ||
					result.error ||
					`${connector.name} did not finish signing in.`;
			}
			serverStatuses = await listMcpServers();
		} catch (error) {
			connectError = error instanceof Error ? error.message : 'OAuth connect failed';
		} finally {
			connectingId = '';
		}
	}

	function disconnect(connector: DefaultConnector) {
		const id = defaultConnectorServerId(connector.id);
		mcp = {
			...mcp,
			servers: (mcp.servers ?? []).filter((server) => server.id !== id)
		};
	}

	function icon(svg: string) {
		return (node: HTMLElement) => {
			const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml');
			const image = parsed.querySelector('svg');
			node.replaceChildren(image ?? '');
		};
	}

	function modeLabel(server: MCPServerConfig | undefined): string {
		if (!server) return '';
		return server.transport === 'http' ? 'Remote' : 'Local';
	}

	export function syncFields() {
		mcpPanel?.syncFields();
	}
</script>

<section class="connector-panel settings-panel-frame">
	<div class="settings-panel-body">
		<SettingsSection inline title="Official Skill Plugin">
			<article class="connector-card cstack-card">
				<img class="cstack-icon" src="/app_icon.png" alt="" width="28" height="28" />
				<div class="connector-copy">
					<h4>
						cstack
						{#if cstackPack?.installed_version}
							<span class="connector-live" aria-label="Installed"></span>
						{/if}
					</h4>
					<p>Workflow pack for playbooks, principles, and the skills they name.</p>
					<p class="connector-meta">{cstackSourceLabel(cstackPack)}</p>
					{#if cstackFetchLabel(cstackPack)}
						<p class="connector-meta">{cstackFetchLabel(cstackPack)}</p>
					{/if}
					{#if cstackPack?.last_install_error}
						<p class="connector-meta">
							The copy shipped with the app could not be installed. The installed
							files stay in use.
						</p>
					{/if}
					{#if cstackPack?.kept_edits.length}
						<p class="connector-meta">
							{cstackKeptLabel(cstackPack.kept_edits.length)}
						</p>
						<ul class="connector-meta cstack-kept">
							{#each cstackPack.kept_edits as path (path)}
								<li>{path}</li>
							{/each}
						</ul>
					{/if}
				</div>
				<SettingsButton
					variant="secondary"
					disabled={updatingCstack || !cstackPack}
					onclick={updateCstack}
				>
					{updatingCstack ? 'Updating…' : 'Update'}
				</SettingsButton>
			</article>
			{#if cstackError}
				<p class="catalog-error">{cstackError}</p>
			{/if}
			<div class="settings-section-heading">
				<h3>Default connectors</h3>
				<p>
					Enable verified MCP services without writing the configuration yourself.
					Connecting one creates a normal MCP server entry and does not remove your custom
					servers.
				</p>
			</div>
			{#if catalogError}
				<p class="catalog-error">{catalogError}</p>
			{/if}
			{#if connectError}
				<p class="catalog-error">{connectError}</p>
			{/if}
			<div class="connector-list">
				{#each connectors as connector (connector.id)}
					{@const server = (mcp.servers ?? []).find(
						(item) => item.id === defaultConnectorServerId(connector.id)
					)}
					<article class="connector-card" class:is-unavailable={isUnavailable(connector)}>
						<span class="connector-icon" {@attach icon(connector.iconSvg)}></span>
						<div class="connector-copy">
							<h4>
								{connector.name}
								{#if isLive(connector)}
									<span class="connector-live" aria-label="Connected"></span>
								{/if}
							</h4>
							<p>{connector.description}</p>
							{#if !isUnavailable(connector)}
								<p class="connector-meta">
									{connector.modes[0]?.id === 'local' ? 'Local' : 'Remote'}
									{#if server}
										· {modeLabel(server)} server configured
									{/if}
								</p>
							{/if}
						</div>
						{#if isUnavailable(connector)}
							{#if isConnected(connector)}
								<SettingsButton
									variant="secondary"
									onclick={() => disconnect(connector)}
								>
									Disconnect
								</SettingsButton>
							{:else}
								<span class="connector-unavailable">
									{connector.unavailableReason || 'Currently unavailable'}
								</span>
							{/if}
						{:else if isConnected(connector)}
							<SettingsButton
								variant="secondary"
								onclick={() => disconnect(connector)}
							>
								Disconnect
							</SettingsButton>
						{:else}
							<SettingsButton
								variant="secondary"
								disabled={connectingId !== ''}
								onclick={() => connect(connector)}
							>
								{connectingId === connector.id ? 'Connecting…' : 'Connect'}
							</SettingsButton>
						{/if}
					</article>
				{/each}
			</div>
		</SettingsSection>

		<SettingsMCPPanel bind:this={mcpPanel} bind:mcp {onPersistBeforeRuntimeAction} />
	</div>
</section>

<style>
	.connector-list {
		--connector-row-height: 92px;
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		grid-auto-rows: var(--connector-row-height);
		gap: var(--space-8);
		max-height: calc(var(--connector-row-height) * 5 + 8px * 4);
		overflow-y: auto;
		padding-right: var(--space-2);
	}

	.connector-card {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-16);
		min-height: 0;
		padding: var(--space-12);
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-12);
		background: var(--surface-alpha-58);
		overflow: hidden;
	}

	.connector-card.is-unavailable {
		opacity: 0.55;
	}

	.cstack-card {
		grid-column: 1 / -1;
		height: auto;
	}

	.cstack-icon {
		width: 28px;
		height: 28px;
		flex: 0 0 auto;
		border-radius: var(--radius-6);
	}

	.connector-icon {
		display: inline-flex;
		width: 28px;
		height: 28px;
		flex: 0 0 auto;
	}

	.connector-icon :global(svg) {
		width: 28px;
		height: 28px;
		fill: currentColor;
	}

	.catalog-error {
		margin: 0;
		color: var(--status-error);
		font-size: 13px;
	}

	.connector-copy {
		flex: 1;
		min-width: 0;
	}

	.connector-unavailable {
		flex: 0 0 auto;
		color: color-mix(in srgb, var(--text-main) 58%, transparent);
		font-size: 12px;
		font-weight: 700;
	}

	.connector-card h4,
	.connector-card p {
		margin: 0;
	}

	.connector-card h4 {
		display: flex;
		align-items: center;
		gap: var(--space-7);
		font-size: 14px;
	}

	.connector-live {
		width: 8px;
		height: 8px;
		border-radius: var(--radius-pill);
		background: var(--status-success);
		box-shadow: 0 0 0 3px var(--grass-alpha-16);
	}

	.connector-card p {
		margin-top: var(--space-3);
		color: color-mix(in srgb, var(--text-main) 72%, transparent);
		font-size: 12px;
		line-height: 1.45;
		overflow: hidden;
		display: -webkit-box;
		line-clamp: 2;
		-webkit-line-clamp: 2;
		-webkit-box-orient: vertical;
	}

	.connector-meta {
		font-size: 11px;
	}

	.cstack-kept {
		margin: 0;
		padding-left: var(--space-16);
	}

	@media (max-width: 720px) {
		.connector-list {
			grid-template-columns: 1fr;
			max-height: calc(var(--connector-row-height) * 5 + 8px * 4);
		}

		.connector-card {
			align-items: flex-start;
			flex-direction: column;
		}
	}
</style>
