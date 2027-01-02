<script lang="ts">
	import { CircleCheck, ExternalLink, LoaderCircle, LogIn, RefreshCw } from '@lucide/svelte';
	import SettingsButton from '#lib/features/settings/components/SettingsButton.svelte';
	import SettingsField from '#lib/features/settings/components/SettingsField.svelte';
	import OllamaRuntimeStatus from '#lib/features/settings/components/providers/OllamaRuntimeStatus.svelte';
	import { isFixedBuiltinProvider } from '#lib/features/settings/schema.js';
	import type { ProviderConfig } from '#lib/types.js';
	import { API_KEY_PAGES, providerLabel } from '#lib/features/onboarding/setup-wizard.js';
	import type { SetupWizardController } from '#lib/features/onboarding/setup-wizard-controller.svelte.js';
	import ProviderTabs from './ProviderTabs.svelte';
	import StepIntro from './StepIntro.svelte';

	let { wizard }: { wizard: SetupWizardController } = $props();
	const auth = $derived(wizard.auth);
	const memory = $derived(wizard.memory);
	const provider = $derived(wizard.selectedProvider);

	let showEndpoint = $state(false);

	function openPage(url: string) {
		if (window.electronAPI?.openExternal) void window.electronAPI.openExternal(url);
		else window.open(url, '_blank', 'noopener,noreferrer');
	}

	function advanceOnEnter(event: KeyboardEvent) {
		if (event.key !== 'Enter' || event.isComposing) return;
		const pending = wizard.selectedProviders.find((p) => !wizard.providerIsConnected(p));
		if (pending) wizard.showProvider(pending.id);
		else wizard.next();
	}
</script>

{#snippet connectedBadge(tab: ProviderConfig)}
	{#if wizard.providerIsConnected(tab)}
		<span class="ok" role="img" aria-label="Connected"><CircleCheck size={14} /></span>
	{/if}
{/snippet}

{#snippet signIn(
	service: string,
	status: { authenticated: boolean; error?: string } | undefined,
	starting: boolean,
	checking: boolean,
	available: boolean,
	start: () => Promise<void>,
	refresh: () => Promise<void>
)}
	<div class="settings-panel-frame setup-wizard-fields">
		<p class={['status', { ok: status?.authenticated }]} aria-live="polite">
			{#if status?.authenticated}
				<CircleCheck size={15} /> Signed in with {service}.
			{:else if starting}
				Finish signing in with {service} in your browser.
			{:else if !available}
				{service} sign-in is only available in the desktop app.
			{:else}
				{status?.error ?? 'Not signed in yet.'}
			{/if}
		</p>
		<div class="setup-wizard-actions">
			<SettingsButton
				variant={status?.authenticated ? 'secondary' : 'primary'}
				onclick={start}
				disabled={starting || !available}
			>
				{#if starting}<LoaderCircle size={14} class="spin" />{:else}<LogIn size={14} />{/if}
				{status?.authenticated ? 'Sign in again' : `Sign in with ${service}`}
			</SettingsButton>
			<SettingsButton onclick={refresh} disabled={checking || !available}>
				{#if checking}<LoaderCircle size={14} class="spin" />{:else}<RefreshCw
						size={14}
					/>{/if}
				Check session
			</SettingsButton>
		</div>
	</div>
{/snippet}

{#snippet endpoint(target: ProviderConfig)}
	<SettingsField label="Base URL">
		<input
			type="url"
			placeholder="https://example.com/v1"
			spellcheck="false"
			value={target.baseURL}
			oninput={(e) => wizard.patchProvider(target.id, { baseURL: e.currentTarget.value })}
			onkeydown={advanceOnEnter}
		/>
	</SettingsField>
{/snippet}

<ProviderTabs
	providers={wizard.selectedProviders}
	activeProviderId={wizard.activeProviderId}
	onSelect={wizard.showProvider}
	badge={connectedBadge}
/>
{#if provider}
	{#if provider.method === 'codex'}
		<StepIntro>
			Use your ChatGPT Plus or Pro subscription. You sign in through the browser, and
			Cometline keeps the session on this computer. No API key needed.
		</StepIntro>
		{@render signIn(
			'ChatGPT',
			auth.codexAuthStatus,
			auth.startingCodexLogin,
			auth.checkingCodexAuth,
			Boolean(window.electronAPI?.startCodexLogin),
			auth.startCodexLogin,
			auth.refreshCodexAuthStatus
		)}
	{:else if provider.method === 'xai'}
		<StepIntro>
			Use your SuperGrok or X Premium subscription. You sign in through the browser, and
			Cometline keeps the session on this computer. No API key needed.
		</StepIntro>
		{@render signIn(
			'Grok',
			auth.xaiAuthStatus,
			auth.startingXaiLogin,
			auth.checkingXaiAuth,
			Boolean(window.electronAPI?.startXaiLogin),
			auth.startXaiLogin,
			auth.refreshXaiAuthStatus
		)}
	{:else if provider.method === 'ollama'}
		<StepIntro>
			Ollama runs models on this computer, so your chats stay private and you don't need an
			API key. You'll download a model in the next step.
		</StepIntro>
		<OllamaRuntimeStatus
			health={memory.ollamaHealth}
			checking={memory.checkingOllama}
			onRefresh={() => void memory.refreshOllamaHealth()}
		/>
		{#if memory.ollamaWizardError}
			<p class="settings-field-hint error" role="alert">{memory.ollamaWizardError}</p>
		{/if}
	{:else}
		{@const fixed = isFixedBuiltinProvider(provider.id)}
		{@const keyPage = API_KEY_PAGES[provider.method]}
		<StepIntro>
			{#if fixed}
				Paste an API key from {providerLabel(provider)}.
			{:else}
				Connect any service that speaks the OpenAI API.
			{/if}
			The key stays on this computer and is only sent to that provider.
		</StepIntro>
		<div class="settings-panel-frame setup-wizard-fields">
			{#if !fixed}
				<SettingsField label="Name">
					<input
						type="text"
						value={provider.name}
						placeholder="Provider name"
						oninput={(e) =>
							wizard.patchProvider(provider.id, { name: e.currentTarget.value })}
					/>
				</SettingsField>
				{@render endpoint(provider)}
			{/if}
			<SettingsField label="API key">
				<div class="setup-wizard-inline">
					<input
						type={wizard.showApiKey ? 'text' : 'password'}
						placeholder="Paste your API key"
						spellcheck="false"
						autocomplete="off"
						value={provider.apiKey}
						oninput={(e) =>
							wizard.patchProvider(provider.id, { apiKey: e.currentTarget.value })}
						onkeydown={advanceOnEnter}
					/>
					<SettingsButton onclick={wizard.toggleShowApiKey}>
						{wizard.showApiKey ? 'Hide' : 'Show'}
					</SettingsButton>
				</div>
			</SettingsField>
			{#if fixed}
				<div class="setup-wizard-actions spread">
					{#if keyPage}
						<SettingsButton variant="link" onclick={() => openPage(keyPage)}>
							Get an API key <ExternalLink size={12} />
						</SettingsButton>
					{/if}
					<SettingsButton
						variant="link"
						aria-expanded={showEndpoint}
						onclick={() => (showEndpoint = !showEndpoint)}
					>
						{showEndpoint ? 'Hide endpoint' : 'Change endpoint'}
					</SettingsButton>
				</div>
				{#if showEndpoint}
					{@render endpoint(provider)}
				{/if}
			{/if}
		</div>
	{/if}
{/if}

<style>
	.status {
		display: flex;
		align-items: center;
		gap: var(--space-6);
		margin: 0;
		font-size: 13px;
		color: var(--text-muted);
	}

	.ok {
		display: inline-flex;
		color: var(--status-success);
	}

	.spread {
		justify-content: space-between;
	}
</style>
