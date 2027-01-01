<script lang="ts">
	import { onMount } from 'svelte';
	import type { Session } from '#lib/types.js';

	let {
		session,
		x,
		y,
		onPin,
		onRename,
		onClose
	}: {
		session: Session;
		x: number;
		y: number;
		onPin: () => void;
		onRename: () => void;
		onClose: () => void;
	} = $props();

	let menuEl = $state<HTMLDivElement | null>(null);

	function handlePin() {
		onPin();
		onClose();
	}

	function handleRename() {
		onRename();
		onClose();
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.preventDefault();
			onClose();
		}
	}

	function handlePointerDown(event: PointerEvent) {
		if (menuEl && !menuEl.contains(event.target as Node)) {
			onClose();
		}
	}

	onMount(() => {
		window.addEventListener('pointerdown', handlePointerDown);
		window.addEventListener('keydown', handleKeydown);
		return () => {
			window.removeEventListener('pointerdown', handlePointerDown);
			window.removeEventListener('keydown', handleKeydown);
		};
	});
</script>

<div
	bind:this={menuEl}
	class="session-context-menu"
	style:left="{x}px"
	style:top="{y}px"
	role="menu"
>
	<button class="menu-item context-menu-option" role="menuitem" onclick={handleRename}
		>Rename</button
	>
	<button class="menu-item context-menu-option" role="menuitem" onclick={handlePin}>
		{session.pinned ? 'Unpin session' : 'Pin session'}
	</button>
</div>

<style>
	.session-context-menu {
		position: fixed;
		z-index: 100;
		min-width: 148px;
		padding: var(--space-4);
		border-radius: var(--radius-8);
		border: 1px solid var(--border-soft);
		background: var(--surface-elevated, var(--panel-bg));
		box-shadow: 0 8px 24px var(--ink-alpha-12);
	}

	.menu-item:hover {
		background: var(--shadow-alpha-6);
	}
</style>
