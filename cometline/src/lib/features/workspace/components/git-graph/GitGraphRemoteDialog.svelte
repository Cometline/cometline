<script lang="ts">
	let {
		open,
		title,
		description,
		remotes,
		remote,
		onCancel,
		onConfirm,
		onRemoteChange
	}: {
		open: boolean;
		title: string;
		description: string;
		remotes: string[];
		remote: string;
		onCancel: () => void;
		onConfirm: () => void;
		onRemoteChange: (remote: string) => void;
	} = $props();
</script>

{#if open}
	<dialog open class="remote-dialog" aria-labelledby="remote-dialog-title">
		<h2 id="remote-dialog-title">{title}</h2>
		<p>{description}</p>
		<label class="field">
			<span>Remote</span>
			<select value={remote} onchange={(event) => onRemoteChange(event.currentTarget.value)}>
				{#each remotes as name (name)}
					<option value={name}>{name}</option>
				{/each}
			</select>
		</label>
		<div class="actions">
			<button type="button" class="dialog-action compact muted" onclick={onCancel}
				>Cancel</button
			>
			<button type="button" class="dialog-action compact accent" onclick={onConfirm}
				>Push</button
			>
		</div>
	</dialog>
{/if}

<style>
	.remote-dialog {
		position: fixed;
		top: 50%;
		left: 50%;
		margin: 0;
		transform: translate(-50%, -50%);
		width: min(360px, calc(100vw - 48px));
		padding: var(--space-18);
		border: 1px solid var(--border-subtle, var(--shadow-alpha-10));
		border-radius: var(--radius-12);
		background: var(--panel-bg);
	}
	.remote-dialog::backdrop {
		background: var(--charcoal-alpha-28);
	}
	h2 {
		margin: 0;
		font-size: 15px;
		font-weight: 650;
	}
	p {
		margin: var(--space-8) 0 var(--space-12);
		font-size: 12px;
		color: var(--text-muted);
	}
	.field {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		font-size: 12px;
	}
	select {
		padding: var(--space-8) var(--space-10);
		border: 1px solid var(--border-subtle, var(--shadow-alpha-10));
		border-radius: var(--radius-8);
		background: var(--panel-bg);
		color: var(--text-main);
	}
	.actions {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-8);
		margin-top: var(--space-14);
	}
</style>
