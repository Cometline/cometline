<script lang="ts">
	import SettingsField from '../SettingsField.svelte';
	import SettingsButton from '../SettingsButton.svelte';
	import SecretInput from '../SecretInput.svelte';
	import { isStoredSecret } from '#lib/stored-secret.js';
	import { LogIn, LoaderCircle, RefreshCw } from '@lucide/svelte';
	import type { ProviderConfig, ProviderMethod } from '#lib/types.js';
	import { isFixedBuiltinProvider } from '#lib/features/settings/schema.js';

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
		provider,
		codexAuthStatus,
		checkingCodexAuth = false,
		startingCodexLogin = false,
		xaiAuthStatus,
		checkingXaiAuth = false,
		startingXaiLogin = false,
		onUpdate,
		onSetMethod,
		onStartCodexLogin,
		onRefreshCodexAuth,
		onStartXaiLogin,
		onRefreshXaiAuth
	}: {
		provider: ProviderConfig;
		codexAuthStatus?: CodexAuthStatus;
		checkingCodexAuth?: boolean;
		startingCodexLogin?: boolean;
		xaiAuthStatus?: XaiAuthStatus;
		checkingXaiAuth?: boolean;
		startingXaiLogin?: boolean;
		onUpdate: (patch: Partial<ProviderConfig>) => void;
		onSetMethod: (method: ProviderMethod) => void;
		onStartCodexLogin: () => void;
		onRefreshCodexAuth: () => void;
		onStartXaiLogin: () => void;
		onRefreshXaiAuth: () => void;
	} = $props();

	function methodNeedsApiKey(method: ProviderMethod) {
		return method !== 'codex' && method !== 'xai' && method !== 'ollama';
	}
</script>

<div class="form-grid">
	<SettingsField label="Name" locked={isFixedBuiltinProvider(provider.id)}>
		<input
			class:locked={isFixedBuiltinProvider(provider.id)}
			value={provider.name}
			oninput={(e) => onUpdate({ name: e.currentTarget.value })}
			placeholder="Provider name"
			spellcheck="false"
			disabled={isFixedBuiltinProvider(provider.id)}
		/>
	</SettingsField>

	<SettingsField label="Method" locked={isFixedBuiltinProvider(provider.id)}>
		<select
			class:locked={isFixedBuiltinProvider(provider.id)}
			value={provider.method}
			onchange={(e) => onSetMethod(e.currentTarget.value as ProviderMethod)}
			disabled={isFixedBuiltinProvider(provider.id)}
		>
			<option value="codex">ChatGPT Codex</option>
			<option value="xai">xAI Grok Subscription</option>
			<option value="openai">OpenAI</option>
			<option value="anthropic">Anthropic</option>
			<option value="ollama">Ollama Local</option>
			<option value="opencode-go">OpenCode Go</option>
			<option value="openai-compatible">Advanced / Custom endpoint</option>
		</select>
	</SettingsField>

	{#if provider.method !== 'ollama'}
		<SettingsField label="Base URL">
			<input
				value={provider.baseURL}
				oninput={(e) => onUpdate({ baseURL: e.currentTarget.value })}
				placeholder="https://example.com/v1"
				spellcheck="false"
			/>
		</SettingsField>
	{/if}

	{#if methodNeedsApiKey(provider.method)}
		<div class="secret-field">
			<SettingsField label="API Key">
				{#key provider.id}
					<SecretInput
						value={provider.apiKey}
						onchange={(apiKey) => onUpdate({ apiKey })}
						placeholder="sk-..."
					/>
				{/key}
			</SettingsField>
			{#if isStoredSecret(provider.apiKey)}
				<SettingsButton variant="link" onclick={() => onUpdate({ apiKey: '' })}
					>Remove saved key</SettingsButton
				>
			{/if}
		</div>
	{:else if provider.method === 'codex'}
		<div class="field-note">
			<span>Authentication</span>
			<p>
				Uses your ChatGPT Plus/Pro browser sign-in and stores a local Codex-compatible
				session at <code>~/.codex/auth.json</code>. No API key or Codex CLI install is
				required.
			</p>
			{#if codexAuthStatus}
				<p class:ok={codexAuthStatus.authenticated}>
					{codexAuthStatus.authenticated
						? 'Signed in with ChatGPT browser session.'
						: (codexAuthStatus.error ?? 'Not signed in.')}
				</p>
			{/if}
			<div class="inline-actions">
				<SettingsButton
					onclick={onStartCodexLogin}
					disabled={startingCodexLogin || !window.electronAPI?.startCodexLogin}
				>
					{#if startingCodexLogin}<span class="spin"><LoaderCircle size={14} /></span
						>{:else}<LogIn size={14} />{/if}
					Sign in with ChatGPT
				</SettingsButton>
				<SettingsButton
					onclick={onRefreshCodexAuth}
					disabled={checkingCodexAuth || !window.electronAPI?.getCodexAuthStatus}
				>
					{#if checkingCodexAuth}<span class="spin"><LoaderCircle size={14} /></span
						>{:else}<RefreshCw size={14} />{/if}
					Check session
				</SettingsButton>
			</div>
		</div>
	{:else if provider.method === 'xai'}
		<div class="field-note">
			<span>Authentication</span>
			<p>
				Uses your SuperGrok or X Premium subscription through xAI OAuth. The session is
				stored locally at <code>~/.cometmind/xai/auth.json</code>.
			</p>
			{#if xaiAuthStatus}
				<p class:ok={xaiAuthStatus.authenticated}>
					{xaiAuthStatus.authenticated
						? 'Signed in with Grok subscription.'
						: (xaiAuthStatus.error ?? 'Not signed in.')}
				</p>
			{/if}
			<div class="inline-actions">
				<SettingsButton
					onclick={onStartXaiLogin}
					disabled={startingXaiLogin || !window.electronAPI?.startXaiLogin}
				>
					{#if startingXaiLogin}<span class="spin"><LoaderCircle size={14} /></span
						>{:else}<LogIn size={14} />{/if}
					Sign in with Grok
				</SettingsButton>
				<SettingsButton
					onclick={onRefreshXaiAuth}
					disabled={checkingXaiAuth || !window.electronAPI?.getXaiAuthStatus}
				>
					{#if checkingXaiAuth}<span class="spin"><LoaderCircle size={14} /></span
						>{:else}<RefreshCw size={14} />{/if}
					Check session
				</SettingsButton>
			</div>
		</div>
	{/if}
</div>

<style>
	.secret-field {
		display: grid;
		align-content: start;
		justify-items: start;
		gap: var(--space-4);
	}

	.secret-field :global(.settings-field) {
		justify-self: stretch;
	}

	.form-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-12);
		margin-bottom: var(--space-16);
	}

	.field-note {
		display: grid;
		grid-column: 1 / -1;
		gap: var(--space-6);
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-11);
		background: var(--surface-alpha-55);
		padding: var(--space-10) var(--space-11);
		font-size: 12px;
		color: var(--text-muted);
	}

	.field-note span {
		font-weight: 700;
	}

	.field-note p {
		max-width: 640px;
		font-weight: 500;
		line-height: 1.45;
		margin: 0;
	}

	.field-note p.ok {
		color: var(--color-24745d);
		font-weight: 650;
	}

	.inline-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
		padding-top: var(--space-2);
	}
</style>
