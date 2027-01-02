<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';
	import {
		STORED_SECRET,
		STORED_SECRET_PLACEHOLDER,
		isStoredSecret
	} from '#lib/stored-secret.js';

	let {
		value,
		onchange,
		placeholder = '',
		type = 'password',
		...attributes
	}: Omit<HTMLInputAttributes, 'value' | 'onchange' | 'placeholder' | 'type'> & {
		value: string;
		onchange: (value: string) => void;
		placeholder?: string;
		type?: 'password' | 'text';
	} = $props();

	const stored = $derived(isStoredSecret(value));
	// Remember that a secret was stored, so erasing a typed replacement keeps it.
	let kept = false;

	function input(typed: string) {
		if (stored) kept = true;
		else if (!value) kept = false;
		onchange(typed || (kept ? STORED_SECRET : ''));
	}
</script>

<input
	{...attributes}
	{type}
	value={stored ? '' : value}
	placeholder={stored ? STORED_SECRET_PLACEHOLDER : placeholder}
	oninput={(e) => input(e.currentTarget.value)}
	spellcheck="false"
	autocomplete="off"
/>
