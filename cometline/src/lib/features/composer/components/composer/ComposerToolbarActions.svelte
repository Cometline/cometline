<script lang="ts">
	import { Send, Square } from '@lucide/svelte';
	import ContextWindowRing from '#lib/features/composer/components/ContextWindowRing.svelte';
	import Tooltip from '#lib/components/Tooltip.svelte';
	import { modelStore } from '#lib/stores/model.svelte.js';
	import type { AgentMode } from '#lib/types.js';

	let {
		contextWindowUsage,
		streaming,
		canSubmit,
		disabled,
		agentMode,
		agentModeKnown,
		onSwitchToAuto,
		onStop,
		onSubmit
	}: {
		contextWindowUsage: { used: number; limit: number; source: 'server' | 'fallback' } | null;
		streaming: boolean;
		canSubmit: boolean;
		disabled: boolean;
		agentMode: AgentMode;
		agentModeKnown: boolean;
		onSwitchToAuto: () => void | Promise<void>;
		onStop?: () => void;
		onSubmit: () => void;
	} = $props();

	const sendLabel = $derived(streaming ? 'Queue follow-up' : 'Send');
</script>

<div class="composer-actions">
	{#if agentMode === 'cstack' && agentModeKnown}
		<Tooltip label="Cstack mode. Press Tab to switch to Auto.">
			<button
				type="button"
				class="mode-chip composer-control"
				onclick={() => void onSwitchToAuto()}
				aria-label="Cstack mode. Click to switch to Auto."
			>
				cstack
			</button>
		</Tooltip>
	{/if}
	{#if contextWindowUsage}
		<ContextWindowRing
			usedTokens={contextWindowUsage.used}
			limitTokens={contextWindowUsage.limit}
			source={contextWindowUsage.source}
		/>
	{/if}
	{#if streaming}
		<Tooltip label="Stop response" action="stopResponse">
			<button
				class="stop-button composer-control"
				onclick={() => onStop?.()}
				aria-label="Stop response"
			>
				<Square size={14} fill="currentColor" stroke-width={0} />
			</button>
		</Tooltip>
	{/if}
	<Tooltip label={sendLabel} action="sendMessage">
		<button
			class="send-button composer-control"
			onclick={onSubmit}
			disabled={!canSubmit || disabled || !modelStore.selected}
			aria-label={sendLabel}
		>
			<Send size={16} stroke-width={1.8} />
		</button>
	</Tooltip>
</div>

<style>
	.composer-actions {
		display: flex;
		align-items: center;
		gap: var(--space-8);
		min-width: 0;
		flex: 0 0 auto;
		margin-left: auto;
	}

	.mode-chip {
		display: inline-flex;
		align-items: center;
		padding: var(--space-5) var(--space-8);
		border: 1px solid var(--hero-composer-glow-ring);
		border-radius: var(--radius-7);
		background: var(--hero-composer-glow-soft);
		color: var(--hero-composer-glow-color);
		box-shadow: 0 0 10px var(--hero-composer-glow-ring);
		font-size: 13px;
		font-weight: 500;
		letter-spacing: 0;
		line-height: 1;
		text-transform: none;
		cursor: pointer;
		transition:
			background 140ms ease,
			color 140ms ease;
	}

	.mode-chip:hover:not(:disabled) {
		background: var(--hero-composer-glow-soft);
		color: var(--text-main);
		box-shadow: 0 0 14px var(--hero-composer-glow-ring);
	}

	.send-button,
	.stop-button {
		display: grid;
		flex-shrink: 0;
		place-items: center;
		padding: var(--space-6);
		border-radius: var(--radius-pill);
		color: color-mix(
			in srgb,
			var(--hero-composer-glow-color, var(--color-72c0ff)) 58%,
			var(--accent)
		) !important;
		transition:
			color 160ms ease,
			background 160ms ease,
			box-shadow 160ms ease;
	}

	.send-button:hover:not(:disabled),
	.stop-button:hover:not(:disabled) {
		color: var(--hero-composer-glow-color, var(--color-72c0ff)) !important;
		background: var(--hero-composer-glow-soft, var(--sky-alpha-24)) !important;
		box-shadow: 0 0 14px var(--hero-composer-glow-ring, var(--sky-alpha-14));
	}

	.send-button:active:not(:disabled),
	.stop-button:active:not(:disabled) {
		background: color-mix(
			in srgb,
			var(--hero-composer-glow-color, var(--color-72c0ff)) 22%,
			transparent
		) !important;
		box-shadow: 0 0 8px var(--hero-composer-glow-ring, var(--sky-alpha-14));
	}
</style>
