<script lang="ts">
	import ConfirmActionModal from '#lib/components/ConfirmActionModal.svelte';
	import SettingsPanel from '#lib/features/settings/components/SettingsPanel.svelte';
	import { settingsStore } from '#lib/stores/settings.svelte.js';
	import { shellStore } from '#lib/stores/shell.svelte.js';

	let retrying = $state(false);

	async function retry() {
		if (retrying) return;
		retrying = true;
		try {
			await Promise.all([
				settingsStore.refreshRuntime(),
				settingsStore.refreshPersonas(true)
			]);
		} catch {
			/* the message stays until CometMind answers */
		} finally {
			retrying = false;
		}
	}
</script>

{#if shellStore.settingsOpen && settingsStore.runtimeLoaded}
	<SettingsPanel />
{:else if shellStore.settingsOpen}
	<ConfirmActionModal
		open
		title="Settings are unavailable"
		description="CometMind is not responding, so settings cannot load. They open here as soon as it is back."
		confirmLabel={retrying ? 'Trying…' : 'Try again'}
		confirmTone="accent"
		onCancel={() => shellStore.closeSettings()}
		onConfirm={() => void retry()}
	/>
{/if}
