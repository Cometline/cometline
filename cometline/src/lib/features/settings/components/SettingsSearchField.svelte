<script lang="ts">
	import { Search } from '@lucide/svelte';
	let {
		label,
		placeholder,
		value = $bindable(''),
		compact = false
	}: { label: string; placeholder: string; value: string; compact?: boolean } = $props();
</script>

<label class="settings-search" class:compact>
	<Search size={14} stroke-width={2} aria-hidden="true" class="search-icon" />
	<input
		class="settings-search-input"
		type="search"
		bind:value
		{placeholder}
		spellcheck="false"
		autocomplete="off"
		aria-label={label}
	/>
</label>
