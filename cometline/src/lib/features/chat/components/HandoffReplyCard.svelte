<script lang="ts">
	import { switchSpace } from '#lib/actions/switch-space.js';
	import type { HandoffReply } from '#lib/features/chat/parse-handoff-reply.js';
	import { BUILTIN_PERSONAS } from '#lib/personas/index.js';
	import { settingsStore } from '#lib/stores/settings.svelte.js';

	let { handoff }: { handoff: HandoffReply } = $props();

	const personaName = $derived(
		settingsStore.settings.app.personas.custom.find((p) => p.id === handoff.personaId)?.name ??
			BUILTIN_PERSONAS.find((p) => p.id === handoff.personaId)?.label ??
			handoff.personaId
	);
	let opening = $state(false);

	async function openConversation() {
		opening = true;
		try {
			await switchSpace(handoff.personaId, handoff.sessionId);
		} finally {
			opening = false;
		}
	}
</script>

<div class="handoff-reply settings-ui">
	<strong>Reply from {personaName}</strong>
	<p>{handoff.reply}</p>
	<button
		type="button"
		class="secondary"
		aria-label="Open conversation with {personaName}"
		disabled={opening}
		onclick={openConversation}
	>
		Open conversation
	</button>
</div>

<style>
	.handoff-reply {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 8px;
		padding: 12px;
		border: 1px solid var(--border-soft);
		border-radius: 12px;
		color: var(--text-main);
		font-size: 13px;
		line-height: 1.5;
		overflow-wrap: anywhere;
	}

	p {
		margin: 0;
		white-space: pre-wrap;
	}
</style>
