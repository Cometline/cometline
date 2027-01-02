<script lang="ts">
	import { onLocalHost, signInDialog as d } from '#lib/provider-auth/sign-in.svelte.js';
	import { openExternalLink } from '#lib/external-link.js';

	let redirect = $state('');
	let copied = $state(false);
	let showPaste = $derived(!d.flow?.callback_listening || !onLocalHost());

	const name = $derived(d.provider === 'xai' ? 'Grok' : 'ChatGPT');
	const other = $derived(d.method === 'browser' ? 'device' : 'browser');

	function open(dialog: HTMLDialogElement) {
		dialog.showModal();
		// Keep Escape and typing away from the surface underneath.
		const onKey = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				event.preventDefault();
				d.cancel();
			}
			if (event.key === 'Escape' || !dialog.contains(event.target as Node))
				event.stopImmediatePropagation();
		};
		window.addEventListener('keydown', onKey, true);
		return () => {
			window.removeEventListener('keydown', onKey, true);
			dialog.close();
			redirect = '';
			copied = false;
		};
	}

	async function copy(code: string) {
		try {
			await navigator.clipboard.writeText(code);
			copied = true;
		} catch {
			/* the code stays selectable */
		}
	}

	function submit(event: SubmitEvent) {
		event.preventDefault();
		void d.submit(redirect);
	}
</script>

{#if d.provider}
	<dialog
		{@attach open}
		class="sign-in"
		aria-labelledby="sign-in-title"
		oncancel={(e) => {
			e.preventDefault();
			d.cancel();
		}}
		onkeydown={(e) => e.stopPropagation()}
	>
		<h2 id="sign-in-title">Sign in with {name}</h2>

		{#if d.flow}
			{@const flow = d.flow}
			{#if flow.method === 'device'}
				<p>Open the {name} page on any device and enter this code.</p>
				<p class="link">{flow.url}</p>
				<div class="code-row">
					<output class="code" aria-label="Sign-in code">{flow.user_code}</output>
					<button
						type="button"
						class="dialog-action compact muted"
						onclick={() => void copy(flow.user_code ?? '')}
						>{copied ? 'Copied' : 'Copy'}</button
					>
				</div>
				{#if d.provider === 'codex'}
					<p>
						This needs device code sign-in turned on in your ChatGPT security settings.
					</p>
				{/if}
			{:else}
				<p>
					Finish signing in on the ChatGPT page. This window closes by itself when you are
					done.
				</p>
				<details bind:open={showPaste}>
					<summary>The page after sign-in did not load?</summary>
					<form onsubmit={submit}>
						<label for="sign-in-redirect"
							>Copy the full address from your browser and paste it here.</label
						>
						<input
							id="sign-in-redirect"
							bind:value={redirect}
							placeholder="http://localhost:1455/auth/callback?code=…"
							autocomplete="off"
							spellcheck="false"
						/>
						<button
							type="submit"
							class="dialog-action compact muted"
							disabled={d.busy || !redirect.trim()}>Finish sign-in</button
						>
					</form>
				</details>
			{/if}
			<p role="status">Waiting for you to sign in…</p>
		{:else if d.busy}
			<p role="status">Starting sign-in…</p>
		{/if}

		{#if d.error}
			<p class="error" role="alert">{d.error}</p>
		{/if}

		{#if d.provider === 'codex'}
			<div>
				<button
					type="button"
					class="dialog-action compact muted"
					disabled={d.busy}
					onclick={() => {
						copied = false;
						d.use(other);
					}}
					>{other === 'device'
						? 'Use a one-time code instead'
						: 'Use browser sign-in instead'}</button
				>
			</div>
		{/if}

		<div class="actions">
			<button type="button" class="dialog-action muted" onclick={d.cancel}>Cancel</button>
			{#if d.flow}
				{@const url = d.flow.url}
				<button
					type="button"
					class="dialog-action accent"
					onclick={() => openExternalLink(url)}>Open {name}</button
				>
			{/if}
		</div>
	</dialog>
{/if}

<style>
	.sign-in {
		position: fixed;
		top: 50%;
		left: 50%;
		margin: 0;
		transform: translate(-50%, -50%);
		box-sizing: border-box;
		width: min(440px, calc(100vw - 48px));
		max-height: calc(100vh - 48px);
		overflow: auto;
		padding: var(--space-22) var(--space-22) var(--space-16);
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-18);
		background: var(--stone-alpha-98);
		box-shadow: 0 18px 48px var(--ink-alpha-18);
		color: var(--text-main);
		font-size: 13px;
		line-height: 1.45;
	}
	.sign-in[open] {
		display: grid;
		gap: var(--space-12);
	}
	.sign-in::backdrop {
		background: var(--charcoal-alpha-32);
		backdrop-filter: blur(8px);
	}
	h2 {
		margin: 0;
		font-size: 16px;
		font-weight: 650;
	}
	p {
		margin: 0;
		color: var(--text-muted);
	}
	p.link {
		color: var(--text-main);
		user-select: all;
		overflow-wrap: anywhere;
	}
	p.error {
		color: var(--color-e11d48);
		overflow-wrap: anywhere;
	}
	.code-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-12);
		padding: var(--space-12);
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-10);
		background: var(--panel-bg);
	}
	.code {
		font-family: var(--font-mono, monospace);
		font-size: 22px;
		font-weight: 650;
		letter-spacing: 0.08em;
		user-select: all;
		overflow-wrap: anywhere;
	}
	summary {
		cursor: pointer;
		color: var(--text-muted);
	}
	form {
		display: grid;
		justify-items: start;
		gap: var(--space-8);
		margin-top: var(--space-8);
	}
	input {
		box-sizing: border-box;
		width: 100%;
		padding: var(--space-9) var(--space-11);
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-10);
		background: var(--panel-bg);
		color: var(--text-main);
		font: inherit;
	}
	.actions {
		display: flex;
		gap: var(--space-8);
		margin-top: var(--space-6);
	}
</style>
