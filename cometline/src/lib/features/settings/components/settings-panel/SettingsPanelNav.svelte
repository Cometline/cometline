<script lang="ts">
	import { Brain, Cable, Keyboard, Users, Power, Settings } from '@lucide/svelte';
	import type { SettingsSection } from '../../settings-controller.svelte';

	let {
		activeSection,
		navSectionDirty,
		onSelect
	}: {
		activeSection: SettingsSection;
		navSectionDirty: (section: SettingsSection) => boolean;
		onSelect: (section: SettingsSection) => void;
	} = $props();

	const items = [
		{ section: 'models', label: 'Models', icon: Settings, tracksPending: true },
		{ section: 'memory', label: 'Memory', icon: Brain, tracksPending: true },
		{ section: 'connector', label: 'Connector', icon: Cable, tracksPending: true },
		{ section: 'personas', label: 'Personas', icon: Users, tracksPending: false },
		{ section: 'shortcuts', label: 'Shortcuts', icon: Keyboard, tracksPending: false },
		{ section: 'app', label: 'App', icon: Power, tracksPending: true }
	] as const;
</script>

<nav class="settings-nav" aria-label="Settings sections">
	{#each items as item (item.section)}
		<button
			class="settings-nav-item"
			class:selected={activeSection === item.section}
			class:has-pending={item.tracksPending && navSectionDirty(item.section)}
			onclick={() => onSelect(item.section)}
		>
			<item.icon size={15} />
			<span>{item.label}</span>
		</button>
	{/each}
</nav>
