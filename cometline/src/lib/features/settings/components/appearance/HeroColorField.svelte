<script lang="ts">
	import SettingsField from '../SettingsField.svelte';
	let {
		label,
		value,
		disabled,
		onInput
	}: {
		label: string;
		value: string;
		disabled: boolean;
		onInput: (value: string) => void;
	} = $props();
</script>

<SettingsField {label}>
	<div class="color-field">
		<input
			type="color"
			{value}
			{disabled}
			aria-label={label}
			oninput={(e) => onInput(e.currentTarget.value)}
		/>
		<input
			type="text"
			{value}
			{disabled}
			spellcheck="false"
			pattern="^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$"
			oninput={(e) => onInput(e.currentTarget.value)}
		/>
	</div>
</SettingsField>

<style>
	.color-field {
		display: flex;
		align-items: center;
		gap: var(--space-8);
		font-weight: 600;
	}
	input[type='text'] {
		flex: 1;
	}
</style>
