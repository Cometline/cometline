<script lang="ts">
	import { onMount } from 'svelte';
	import { settingsStore } from '#lib/stores/settings.svelte.js';
	import { personaAvatarCache } from '#lib/personas/avatar-cache.svelte.js';
	import PersonaMark from '#lib/personas/PersonaMark.svelte';
	import { personaAvatarToken, type ResolvedPersona } from '#lib/personas/index.js';
	import { resolveAvatarToken } from '#lib/personas/face-token.js';
	import { faceActionForSpace, faceExpressionForAction } from '#lib/personas/face-action.js';
	import { spacePhase, spaceSessions } from '#lib/actions/switch-space.js';
	import Tooltip from '#lib/components/Tooltip.svelte';
	import type { ShortcutAction } from '#lib/keyboard-shortcuts.js';
	import { listAllSessions } from '#lib/client/cometmind.js';
	import { foreground } from '#lib/stores/foreground.svelte.js';
	import { chatStore } from '#lib/stores/chat.svelte.js';
	import { unreadSessionOutputStore } from '#lib/stores/unread-session-output.svelte.js';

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

	const custom = $derived(settingsStore.settings.app.personas.custom);

	onMount(() => {
		let cancelled = false;
		for (const option of options) {
			void listAllSessions(option.id)
				.then(({ sessions }) => {
					if (!cancelled) unreadSessionOutputStore.rememberSessions(sessions);
				})
				.catch(() => {});
		}
		return () => {
			cancelled = true;
		};
	});

	let now = $state(Date.now());

	$effect(() => {
		const timer = setInterval(() => {
			now = Date.now();
		}, 1000);
		return () => clearInterval(timer);
	});

	function faceFor(personaId: string) {
		const sessions = spaceSessions(personaId);
		const openHere = personaId === foreground.id;
		const openId = openHere ? chatStore.sessionID : undefined;
		const current =
			sessions.find((item) => item.id === openId) ?? sessions.find((item) => item.running);
		const sessionId = current?.id;
		const running = sessions.some(
			(item) => item.running || (openHere && chatStore.isStreamingFor(item.id))
		);
		const unread =
			unreadSessionOutputStore.hasUnreadForPersona(personaId) ||
			sessions.some((item) => unreadSessionOutputStore.isUnread(item.id));
		return {
			current,
			running,
			unread,
			expression: faceExpressionForAction(
				faceActionForSpace({
					running,
					unread,
					failed: sessionId ? chatStore.hasRunError(sessionId) : false,
					watching: personaId === active.id,
					items:
						sessionId !== undefined && sessionId === openId
							? chatStore.items
							: undefined,
					phase: sessionId ? spacePhase(sessionId) : undefined,
					now
				})
			)
		};
	}

	function shortcutFor(index: number): ShortcutAction | undefined {
		const activeIndex = options.findIndex((option) => option.id === active.id);
		if (index === activeIndex - 1) return 'previousSpace';
		if (index === activeIndex + 1) return 'nextSpace';
		return undefined;
	}

	function handleKeys(event: KeyboardEvent) {
		if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
		event.preventDefault();
		const group = event.currentTarget as HTMLElement;
		const items = Array.from(group.querySelectorAll<HTMLButtonElement>('button'));
		const index = items.indexOf(event.target as HTMLButtonElement);
		const next = index + (event.key === 'ArrowRight' ? 1 : -1);
		const target =
			event.key === 'Home'
				? 0
				: event.key === 'End'
					? items.length - 1
					: (next + items.length) % items.length;
		items[target]?.focus();
	}
</script>

<div
	class="space-picker"
	role="radiogroup"
	aria-label="Spaces"
	tabindex="-1"
	onkeydown={handleKeys}
>
	{#each options as option, index (option.id)}
		{@const selected = option.id === active.id}
		{@const face =
			resolveAvatarToken(personaAvatarToken(option, custom), option.id).kind !== 'image'}
		{@const pose = faceFor(option.id)}
		<Tooltip label={option.label} action={shortcutFor(index)}>
			<button
				type="button"
				role="radio"
				aria-checked={selected}
				aria-label={pose.unread ? `${option.label}, unread` : option.label}
				class={{ active: selected, unread: pose.unread, running: pose.running }}
				{disabled}
				onclick={() => {
					if (!selected) onSelect(option.id);
				}}
			>
				<span class={['avatar', { face }]} data-space-id={option.id} aria-hidden="true">
					<PersonaMark
						avatarSrc={personaAvatarCache.avatarSrcFor(option)}
						avatarToken={personaAvatarToken(option, custom)}
						seed={`${option.id}:${pose.current?.id ?? ''}`}
						animated={selected || face}
						active={selected && pose.running}
						follow={selected}
						expression={pose.expression}
					/>
				</span>
				{#if pose.unread}
					<span class="notify-dot" aria-hidden="true"></span>
				{/if}
			</button>
		</Tooltip>
	{/each}
</div>

<style>
	.space-picker {
		display: flex;
		justify-content: center;
		align-items: flex-end;
		gap: var(--space-8);
		flex-shrink: 0;
		padding: var(--space-8) var(--space-10) var(--space-6);
		overflow-x: auto;
	}

	button {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: var(--space-2);
		border: none;
		border-radius: var(--radius-circle);
		background: transparent;
		cursor: pointer;
		transition: background 160ms ease;
	}

	button .avatar {
		opacity: 0.42;
		transition:
			opacity 160ms ease,
			font-size 160ms ease;
	}

	button.active {
		background: color-mix(in srgb, var(--space-tint) 18%, var(--panel-bg));
	}

	button.active .avatar,
	button.unread .avatar,
	button.running .avatar {
		opacity: 1;
	}

	button:hover:not(:disabled) .avatar {
		opacity: 0.78;
	}

	button.active:hover:not(:disabled) .avatar,
	button.unread:hover:not(:disabled) .avatar,
	button.running:hover:not(:disabled) .avatar {
		opacity: 1;
	}

	button.active:hover:not(:disabled) {
		background: color-mix(in srgb, var(--space-tint) 36%, var(--panel-bg));
	}

	button:disabled {
		cursor: default;
	}

	.avatar {
		display: block;
		width: 1em;
		height: 1em;
		font-size: 14px;
		flex-shrink: 0;
	}

	.notify-dot {
		position: absolute;
		top: 1px;
		right: 1px;
		width: 6px;
		height: 6px;
		border-radius: var(--radius-pill);
		background: var(--session-unread-color);
		box-shadow: 0 0 0 1.5px var(--panel-bg);
	}

	.avatar:not(.face) {
		border-radius: var(--radius-circle);
		overflow: hidden;
	}

	button.active .avatar {
		font-size: 16px;
	}

	@media (prefers-reduced-motion: reduce) {
		button,
		button .avatar {
			transition: none;
		}
	}
</style>
