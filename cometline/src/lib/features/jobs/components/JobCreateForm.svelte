<script lang="ts">
	import SettingsButton from '#lib/features/settings/components/SettingsButton.svelte';
	import WorkspacePathField from '#lib/components/WorkspacePathField.svelte';

	let {
		description = $bindable(''),
		dod = $bindable(''),
		workspacePath = $bindable(''),
		saving = false,
		submitLabel = 'Create',
		onSubmit
	}: {
		description?: string;
		dod?: string;
		workspacePath?: string;
		saving?: boolean;
		submitLabel?: string;
		onSubmit: () => void | Promise<void>;
	} = $props();
</script>

<form
	class="job-create-form settings-ui"
	onsubmit={(e) => {
		e.preventDefault();
		void onSubmit();
	}}
>
	<div class="settings-field">
		<label>
			<span>Description</span>
			<textarea
				class="job-textarea"
				bind:value={description}
				rows={3}
				required
				placeholder="What needs to be done?"
			></textarea>
		</label>
	</div>
	<div class="settings-field">
		<label>
			<span>Definition of done</span>
			<textarea
				class="job-textarea"
				bind:value={dod}
				rows={3}
				placeholder="How will you know it's finished?"
			></textarea>
		</label>
	</div>
	<div class="settings-field">
		<span class="field-label job-field-label">Workspace path (optional)</span>
		<WorkspacePathField bind:value={workspacePath} />
	</div>
	<div class="job-create-actions">
		<SettingsButton type="submit" variant="primary" disabled={saving || !description.trim()}>
			{submitLabel}
		</SettingsButton>
	</div>
</form>

<style>
	.job-create-form {
		display: flex;
		flex-direction: column;
		gap: var(--space-12);
	}

	.job-create-form textarea:focus {
		outline: none;
		border-color: var(--accent-alpha-35);
		box-shadow: 0 0 0 3px var(--accent-alpha-10);
	}

	.job-create-actions {
		display: flex;
		justify-content: flex-end;
	}
</style>
