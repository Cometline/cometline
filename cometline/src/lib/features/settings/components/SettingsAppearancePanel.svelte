<script lang="ts">
	import type {
		CaretTrailSettings,
		ResponseCompleteSoundSettings,
		TerminalAppearanceSettings
	} from '#lib/types.js';
	import TerminalAppearanceSection from './appearance/TerminalAppearanceSection.svelte';
	import CaretTrailSection from './appearance/CaretTrailSection.svelte';
	import ResponseSoundSection from './appearance/ResponseSoundSection.svelte';

	let {
		caretTrail = $bindable(),
		terminal = $bindable(),
		responseCompleteSound = $bindable()
	}: {
		caretTrail: CaretTrailSettings;
		terminal: TerminalAppearanceSettings;
		responseCompleteSound: ResponseCompleteSoundSettings;
	} = $props();
</script>

<section class="appearance-panel settings-panel-frame">
	<div class="settings-panel-body">
		<TerminalAppearanceSection bind:terminal />
		<CaretTrailSection bind:caretTrail />
		<ResponseSoundSection bind:responseCompleteSound />
	</div>
</section>
