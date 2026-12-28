<script lang="ts">
	import ConfirmActionModal from '#lib/components/ConfirmActionModal.svelte';
	import { workspaceLabel } from '#lib/sessions/group-by-workspace.js';
	import WorkspaceGroup from './WorkspaceGroup.svelte';

	let {
		label,
		workspacePath,
		onDeleteWorkspace
	}: {
		label: string;
		workspacePath: string;
		onDeleteWorkspace: (workspacePath: string) => void;
	} = $props();

	let pending = $state<string | null>(null);

	function confirm() {
		const path = pending;
		pending = null;
		if (path) onDeleteWorkspace(path);
	}
</script>

<WorkspaceGroup
	{label}
	{workspacePath}
	sessions={[]}
	canDelete
	collapsed={false}
	currentSessionId={null}
	deletingID={null}
	pinningID={null}
	onToggle={() => {}}
	onNewSession={() => {}}
	onDeleteWorkspace={(path) => (pending = path)}
	onSelectSession={() => {}}
	onDeleteSession={() => {}}
	onPinSession={() => {}}
	onRenameSession={() => {}}
	onSessionContextMenu={() => {}}
/>

<ConfirmActionModal
	open={pending !== null}
	title={`Remove ${pending ? workspaceLabel(pending) : ''}?`}
	description="This removes the empty workspace from the sidebar. It does not delete files on disk."
	confirmLabel="Remove"
	onCancel={() => (pending = null)}
	onConfirm={confirm}
/>
