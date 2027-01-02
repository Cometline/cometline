<script lang="ts">
	import SettingsButton from '#lib/features/settings/components/SettingsButton.svelte';
	import WorkspacePathField from '#lib/components/WorkspacePathField.svelte';

	let {
		description = $bindable(''),
		dod = $bindable(''),
		workspacePath = $bindable(''),
		saving = false,
		onSave
	}: {
		description?: string;
		dod?: string;
		workspacePath?: string;
		saving?: boolean;
		onSave?: () => void | Promise<void>;
	} = $props();
</script>

<form
	class="drawer-form"
	onsubmit={(e) => {
		e.preventDefault();
		void onSave?.();
	}}
>
	<div class="settings-field">
		<label>
			<span>Description</span>
			<textarea class="job-textarea" bind:value={description} rows={3}></textarea>
		</label>
	</div>
	<div class="settings-field">
		<label>
			<span>Definition of done</span>
			<textarea class="job-textarea" bind:value={dod} rows={3}></textarea>
		</label>
	</div>
	<div class="settings-field">
		<span class="field-label job-field-label">Workspace path</span>
		<WorkspacePathField bind:value={workspacePath} />
	</div>
	<SettingsButton type="submit" disabled={saving}>Save changes</SettingsButton>
</form>

<style>
	.drawer-form {
		display: flex;
		flex-direction: column;
		gap: var(--space-12);
	}
</style>
