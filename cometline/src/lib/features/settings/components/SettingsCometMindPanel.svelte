<script lang="ts">
	import SettingsCometMindQueue from './cometmind/SettingsCometMindQueue.svelte';
	import SettingsCometMindRuntime from './cometmind/SettingsCometMindRuntime.svelte';
	import SettingsCometMindSkills from './cometmind/SettingsCometMindSkills.svelte';
	import type { CometMindSettings } from '#lib/cometmind-settings.js';

	let { cometmind = $bindable() }: { cometmind: CometMindSettings } = $props();
</script>

<section class="cometmind-panel settings-panel-frame">
	<div class="settings-panel-body">
		<SettingsCometMindRuntime bind:cometmind />
		<SettingsCometMindSkills bind:cometmind />
		<SettingsCometMindQueue bind:cometmind />
	</div>
</section>
