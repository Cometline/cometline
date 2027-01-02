<script lang="ts">
	import { onMount } from 'svelte';
	import SettingsPanel from '#lib/features/settings/components/SettingsPanel.svelte';
	import { settingsStore } from '#lib/stores/settings.svelte.js';

	let ready = $state(false);
	let loadError = $state('');

	onMount(() => {
		let stop = () => {};
		let closed = false;
		void settingsStore
			.load()
			.then(() => {
				if (!closed) stop = settingsStore.awaitRuntime();
				ready = true;
			})
			.catch((err) => {
				loadError = err instanceof Error ? err.message : 'Failed to load settings';
				ready = true;
			});
		return () => {
			closed = true;
			stop();
		};
	});

	function closeSettingsWindow() {
		window.close();
	}
</script>

<svelte:head>
	<title>Settings - Cometline</title>
</svelte:head>

{#if !ready}
	<div class="settings-loading" role="status">Loading settings...</div>
{:else if loadError}
	<div class="settings-load-error" role="alert">
		<h1>Settings</h1>
		<p>{loadError}</p>
	</div>
{:else if settingsStore.runtimeLoaded}
	<SettingsPanel mode="window" onClose={closeSettingsWindow} />
{:else}
	<div class="settings-load-error" role="status">
		<h1>Settings are unavailable</h1>
		<p>Waiting for CometMind. Settings open here as soon as it responds.</p>
	</div>
{/if}
