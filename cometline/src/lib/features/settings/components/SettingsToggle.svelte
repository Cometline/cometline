<script lang="ts">
	const switchId = $props.id();

	let {
		label,
		description,
		checked = $bindable(false),
		disabled = false,
		onchange,
		onclick,
		title,
		variant = 'row',
		accessibleLabel
	}: {
		label: string;
		description?: string;
		checked?: boolean;
		disabled?: boolean;
		onchange?: (checked: boolean) => void | Promise<void>;
		onclick?: (event: MouseEvent) => void;
		title?: string;
		variant?: 'row' | 'standalone' | 'accent' | 'compact' | 'checkbox' | 'inline-checkbox';
		accessibleLabel?: string;
	} = $props();
	function toggle(event: MouseEvent) {
		if (disabled) return;
		if (onclick) return onclick(event);
		checked = !checked;
		void onchange?.(checked);
	}
</script>

{#snippet control()}
	<button
		type="button"
		id={switchId}
		class="settings-switch"
		class:on={checked}
		class:compact={variant === 'compact'}
		class:accent={variant === 'accent'}
		role="switch"
		aria-checked={checked}
		aria-label={label}
		{title}
		{disabled}
		onclick={toggle}><span></span></button
	>
{/snippet}
{#if variant === 'checkbox' || variant === 'inline-checkbox'}
	{@const inline = variant === 'inline-checkbox'}
	<label class={inline ? 'tool-all-toggle' : 'tool-toggle'}>
		<input
			type="checkbox"
			role="switch"
			aria-label={accessibleLabel ?? label}
			{checked}
			{disabled}
			onclick={toggle}
		/>
		{#if inline}
			<span>{label}</span>
		{:else}
			<span class="tool-toggle-text">
				<strong>{label}</strong>
				{#if description}
					<span class="tool-toggle-desc">{description}</span>
				{/if}
			</span>
		{/if}
	</label>
{:else if variant !== 'row'}
	{@render control()}
{:else}
	<div class="settings-toggle-row">
		<div class="settings-toggle-copy">
			<label class="settings-toggle-label" for={switchId}>{label}</label>
			{#if description}<p class="settings-toggle-description">{description}</p>{/if}
		</div>
		{@render control()}
	</div>
{/if}
