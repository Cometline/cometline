<script lang="ts">
	import type { HTMLButtonAttributes } from 'svelte/elements';
	let {
		variant = 'secondary',
		selected = false,
		type = 'button',
		class: className,
		children,
		...attributes
	}: HTMLButtonAttributes & {
		variant?: 'secondary' | 'primary' | 'danger' | 'icon' | 'link' | 'segment' | 'tile';
		selected?: boolean;
	} = $props();
</script>

<button
	{type}
	class={[
		'settings-action',
		variant === 'segment' ? 'segment-option' : variant,
		className,
		{ selected, active: variant === 'segment' && selected }
	]}
	{...attributes}
>
	{@render children?.()}
</button>
