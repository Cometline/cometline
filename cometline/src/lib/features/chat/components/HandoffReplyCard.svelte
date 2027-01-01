<script lang="ts">
	import { switchSpace } from '#lib/actions/switch-space.js';

	import type { HandoffReply } from '#lib/features/chat/parse-handoff-reply.js';
	import { BUILTIN_PERSONAS, personaAvatarToken, resolvePersona } from '#lib/personas/index.js';
	import { personaAvatarCache } from '#lib/personas/avatar-cache.svelte.js';
	import PersonaMark from '#lib/personas/PersonaMark.svelte';
	import { settingsStore } from '#lib/stores/settings.svelte.js';

	let { handoff }: { handoff: HandoffReply } = $props();

	const custom = $derived(settingsStore.settings.app.personas.custom);
	const resolved = $derived(resolvePersona(handoff.personaId, custom));
	const personaName = $derived(
		custom.find((p) => p.id === handoff.personaId)?.name ??
			BUILTIN_PERSONAS.find((p) => p.id === handoff.personaId)?.label ??
			handoff.personaId
	);
	const avatarToken = $derived(personaAvatarToken(resolved, custom));
	const avatarSrc = $derived(personaAvatarCache.avatarSrcFor(resolved));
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

<div class="handoff-reply">
	<button
		type="button"
		class="fold"
		aria-label={handoff.status
			? `Message from ${personaName} (${handoff.status}). Open conversation`
			: `Open conversation with ${personaName}`}
		disabled={opening}
		onclick={openConversation}
	>
		<span>{handoff.status ? 'Message from' : 'Messaged'}</span>
		<span class="chip">
			<PersonaMark {avatarSrc} {avatarToken} seed={handoff.personaId} />
			<span>{personaName}</span>
		</span>
		{#if handoff.status === 'failed' || handoff.status === 'cancelled'}
			<span>({handoff.status})</span>
		{/if}
	</button>
</div>

<style>
	.handoff-reply {
		display: flex;
		flex-direction: column;
		align-items: center;
		width: fit-content;
		max-width: 100%;
		gap: 8px;
		margin-inline: 0;
		color: var(--text-main, #222);
		opacity: 1;
		font-size: 12px;
		line-height: 1.4;
	}

	.fold :global(img),
	.fold :global(.face),
	.fold :global(.glyph) {
		width: 16px;
		height: 16px;
		border-radius: 999px;
		object-fit: cover;
	}

	.chip:hover {
		background: var(--surface-muted, #f3f3f3);
	}

	.fold {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		padding: 0;
		border: 0;
		background: transparent;
		color: inherit;
		font: inherit;
	}

	.chip {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 1px 8px 1px 2px;
		border-radius: 999px;
		background: transparent;
		color: var(--text-main, #222);
	}
</style>
