<script lang="ts">
	import { settingsStore } from '#lib/stores/settings.svelte.js';
	import {
		resolvePersona,
		personaAvatarSrcset as builtinAvatarSrcset,
		personaAvatarToken
	} from '#lib/personas/index.js';
	import { personaAvatarCache } from '#lib/personas/avatar-cache.svelte.js';
	import PersonaMark from '#lib/personas/PersonaMark.svelte';
	import { resolveAvatarToken } from '#lib/personas/face-token.js';

	let resolvedPersona = $derived(
		resolvePersona(
			settingsStore.settings.app.personaId,
			settingsStore.settings.app.personas.custom
		)
	);
	let avatarSrc = $derived(personaAvatarCache.avatarSrcFor(resolvedPersona, 192));
	let avatarToken = $derived(
		personaAvatarToken(resolvedPersona, settingsStore.settings.app.personas.custom)
	);
	let avatarSrcset = $derived(
		resolvedPersona.kind === 'builtin' ? builtinAvatarSrcset(resolvedPersona) : undefined
	);
	let face = $derived(resolveAvatarToken(avatarToken, resolvedPersona.id).kind !== 'image');
</script>

<div class="empty-state">
	<div class={['avatar', { face }]} aria-hidden="true">
		<PersonaMark
			{avatarSrc}
			{avatarSrcset}
			{avatarToken}
			seed={resolvedPersona.id}
			animated
			follow
		/>
	</div>
	<p class="subtitle">A thought, a task, a file — Cometline continues.</p>
</div>

<style>
	.empty-state {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		text-align: center;
	}

	.avatar {
		width: 82px;
		height: 82px;
		margin-bottom: 24px;
	}

	.avatar:not(.face) {
		background: var(--panel-bg);
		border-radius: 50%;
		box-shadow: var(--shadow-card);
		overflow: hidden;
	}

	.avatar :global(img),
	.avatar :global(.face) {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}

	.avatar:not(.face) :global(img) {
		border-radius: 50%;
	}

	.subtitle {
		font-size: 14px;
		color: var(--text-muted);
		margin: 0;
	}
</style>
