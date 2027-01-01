<script lang="ts">
	import { Sparkles, X } from '@lucide/svelte';

	let { subtitle, onClose }: { subtitle: string; onClose: () => void } = $props();
</script>

<header>
	<div class="title-mark"><Sparkles size={16} /></div>
	<div>
		<h2 id="wizard-title">Welcome to Cometline</h2>
		<p>{subtitle}</p>
	</div>
	<button class="close-btn" aria-label="Close" onclick={onClose}><X size={16} /></button>
</header>

<style>
	header {
		display: flex;
		align-items: center;
		gap: var(--space-12);
		padding: var(--space-18) var(--space-20);
		border-bottom: 1px solid var(--border-soft);
	}

	.title-mark {
		width: 32px;
		height: 32px;
		border-radius: var(--radius-11);
		background: var(--accent-alpha-9);
		color: var(--accent);
		display: grid;
		place-items: center;
		flex-shrink: 0;
	}

	header h2 {
		margin: 0;
		font-size: 17px;
		font-weight: 600;
		color: var(--text-main);
	}

	header p {
		margin: var(--space-2) 0 0;
		font-size: 12px;
		color: var(--text-muted);
	}

	.close-btn {
		margin-left: auto;
	}
</style>
