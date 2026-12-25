<script lang="ts">
	import { settingsStore } from '#lib/stores/settings.svelte.js';
	import {
		resolvePersona,
		personaAvatarSrcset as builtinAvatarSrcset
	} from '#lib/personas/index.js';
	import { personaAvatarCache } from '#lib/personas/avatar-cache.svelte.js';
	import PersonaMark from '#lib/personas/PersonaMark.svelte';

	let resolvedPersona = $derived(
		resolvePersona(
			settingsStore.settings.app.personaId,
			settingsStore.settings.app.personas.custom
		)
	);
	let avatarSrc = $derived(personaAvatarCache.avatarSrcFor(resolvedPersona, 192));
	let avatarToken = $derived(
		resolvedPersona.kind === 'custom' ? resolvedPersona.persona.avatarToken : ''
	);
	let avatarSrcset = $derived(
		resolvedPersona.kind === 'builtin' ? builtinAvatarSrcset(resolvedPersona) : undefined
	);
</script>

<div class="empty-state">
	<div class="avatar rounded-full border border-gray-400" aria-hidden="true">
		<PersonaMark {avatarSrc} {avatarSrcset} {avatarToken} seed={resolvedPersona.id} follow />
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
		background: var(--panel-bg);
		margin-bottom: 24px;
		box-shadow: var(--shadow-card);
		overflow: hidden;
	}

	.avatar :global(img),
	.avatar :global(.face) {
		width: 100%;
		height: 100%;
		object-fit: cover;
		border-radius: 50%;
		display: block;
	}

	.subtitle {
		font-size: 14px;
		color: var(--text-muted);
		margin: 0;
	}
</style>
