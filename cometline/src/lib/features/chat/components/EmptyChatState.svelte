<script lang="ts">
	import ModelPicker from '#lib/features/composer/components/ModelPicker.svelte';
	import { personaRoster } from '#lib/personas/roster.svelte.js';
	import PersonaMark from '#lib/personas/PersonaMark.svelte';

	let face = $derived(!personaRoster.current.hasImageAvatar);
</script>

<div class="empty-state">
	<div class={['avatar', { face }]}>
		<PersonaMark
			avatarSrc={personaRoster.current.avatarSrc}
			avatarToken={personaRoster.current.avatarToken}
			seed={personaRoster.current.id}
			animated
			follow
		/>
		<ModelPicker avatar />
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
		position: relative;
		width: 82px;
		height: 82px;
		margin-bottom: var(--space-24);
	}

	.avatar:not(.face) {
		background: var(--panel-bg);
		border-radius: var(--radius-circle);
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
		border-radius: var(--radius-circle);
	}

	.subtitle {
		font-size: 14px;
		color: var(--text-muted);
		margin: 0;
	}
</style>
