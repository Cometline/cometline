<script lang="ts">
	import { personaAvatarCache } from '#lib/personas/avatar-cache.svelte.js';
	import PersonaMark from '#lib/personas/PersonaMark.svelte';
	import type { ResolvedPersona } from '#lib/personas/index.js';
	import { resolveAvatarToken, type FaceExpressionId } from '#lib/personas/face-token.js';
	import { faceActionFromItems, faceExpressionForAction } from '#lib/personas/face-action.js';
	import { sessionStore } from '#lib/stores/session.svelte.js';
	import { chatStore } from '#lib/stores/chat.svelte.js';

	let {
		active,
		options,
		disabled,
		onSelect
	}: {
		active: ResolvedPersona;
		options: ResolvedPersona[];
		disabled: boolean;
		onSelect: (id: string) => void;
	} = $props();

	const selectedExpression = $derived.by((): FaceExpressionId => {
		const current = sessionStore.current;
		if (!current) return 'calm';
		if (chatStore.hasRunError(current.id)) return faceExpressionForAction('error');
		if (!(current.running || chatStore.isStreamingFor(current.id))) return 'calm';
		if (chatStore.sessionID === current.id) {
			return faceExpressionForAction(faceActionFromItems(chatStore.items, true));
		}
		return faceExpressionForAction('thinking');
	});

	function handleKeys(event: KeyboardEvent) {
		if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
		event.preventDefault();
		const group = event.currentTarget as HTMLElement;
		const items = Array.from(group.querySelectorAll<HTMLButtonElement>('button'));
		const index = items.indexOf(event.target as HTMLButtonElement);
		const next = index + (event.key === 'ArrowRight' ? 1 : -1);
		const target =
			event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (next + items.length) % items.length;
		items[target]?.focus();
	}
</script>

<div class="space-picker" role="radiogroup" aria-label="Spaces" tabindex="-1" onkeydown={handleKeys}>
	{#each options as option (option.id)}
		{@const selected = option.id === active.id}
		{@const face = resolveAvatarToken(option.kind === 'custom' ? option.persona.avatarToken : '', option.id).kind !== 'image'}
		<button
			type="button"
			role="radio"
			aria-checked={selected}
			aria-label={option.label}
			title={option.label}
			class={{ active: selected }}
			{disabled}
			onclick={() => {
				if (!selected) onSelect(option.id);
			}}
		>
			<span class={['avatar', { face }]} aria-hidden="true">
				<PersonaMark
					avatarSrc={personaAvatarCache.avatarSrcFor(option, 96)}
					avatarToken={option.kind === 'custom' ? option.persona.avatarToken : ''}
					seed={option.id}
					animated={selected}
					expression={selected ? selectedExpression : 'calm'}
				/>
			</span>
		</button>
	{/each}
</div>

<style>
	.space-picker {
		display: flex;
		justify-content: center;
		align-items: flex-end;
		gap: 8px;
		flex-shrink: 0;
		padding: 8px 10px 6px;
		overflow-x: auto;
	}

	button {
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 2px;
		border: none;
		border-radius: 50%;
		background: transparent;
		cursor: pointer;
		opacity: 0.42;
		transition:
			opacity 160ms ease,
			background 160ms ease;
	}

	button.active {
		opacity: 1;
		background: color-mix(in srgb, var(--space-tint) 18%, var(--panel-bg));
	}

	button:hover:not(:disabled) {
		opacity: 0.78;
	}

	button.active:hover:not(:disabled) {
		opacity: 1;
		background: color-mix(in srgb, var(--space-tint) 36%, var(--panel-bg));
	}

	button:disabled {
		cursor: default;
	}

	button:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 1px;
	}

	.avatar {
		display: block;
		width: 1em;
		height: 1em;
		font-size: 14px;
		flex-shrink: 0;
		transition: font-size 160ms ease;
	}

	.avatar:not(.face) {
		border-radius: 50%;
		overflow: hidden;
	}

	button.active .avatar {
		font-size: 16px;
	}

	@media (prefers-reduced-motion: reduce) {
		button,
		.avatar {
			transition: none;
		}
	}
</style>
