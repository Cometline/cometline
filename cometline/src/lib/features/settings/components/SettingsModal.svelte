<script lang="ts">
	import SettingsPanel from '#lib/features/settings/components/SettingsPanel.svelte';
	import { settingsStore } from '#lib/stores/settings.svelte.js';
	import { shellStore } from '#lib/stores/shell.svelte.js';
</script>

{#if shellStore.settingsOpen && settingsStore.runtimeLoaded}
	<SettingsPanel />
{/if}
