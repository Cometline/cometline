<script lang="ts">
	import { onMount } from 'svelte';
	import {
		clientToken,
		needsOperatorToken,
		rememberClientToken
	} from '#lib/client/client-token.js';
	import SettingsField from './SettingsField.svelte';

	let {
		onlyWhenMissing = false,
		onchange
	}: { onlyWhenMissing?: boolean; onchange?: () => void } = $props();

	const visible = needsOperatorToken();
	let token = $state('');
	let hadToken = $state(true);

	onMount(() => {
		if (!visible) return;
		void clientToken().then((current) => {
			token = current;
			hadToken = Boolean(current);
		});
	});
</script>

{#if visible && !(onlyWhenMissing && hadToken)}
	<div class="client-token">
		<SettingsField
			label="Client token"
			note="Run `cometmind token` on the CometMind host and paste the result to change settings from this browser."
		>
			<input
				type="password"
				value={token}
				oninput={(e) => {
					token = e.currentTarget.value;
					rememberClientToken(token);
				}}
				{onchange}
				spellcheck="false"
				autocomplete="off"
			/>
		</SettingsField>
	</div>
{/if}

<style>
	.client-token {
		margin-bottom: var(--space-16);
	}
</style>
