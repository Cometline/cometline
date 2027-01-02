<script lang="ts">
	import ConfirmActionModal from '#lib/components/ConfirmActionModal.svelte';
	import type { SidebarController } from '#lib/features/sidebar/sidebar-controller.svelte.js';

	let { sidebar }: { sidebar: SidebarController } = $props();

	const confirmation = $derived(sidebar.confirmation);
</script>

<ConfirmActionModal
	open={confirmation?.kind === 'workspace'}
	title={`Remove ${confirmation?.kind === 'workspace' ? confirmation.label : ''}?`}
	description="This removes the empty workspace from the sidebar. It does not delete files on disk."
	confirmLabel="Remove"
	onCancel={sidebar.cancel}
	onConfirm={() => void sidebar.confirm()}
/>

<ConfirmActionModal
	open={confirmation?.kind === 'session'}
	title={`Delete "${confirmation?.kind === 'session' ? confirmation.title : ''}"?`}
	description="This cannot be undone."
	confirmLabel="Delete"
	secondaryLabel="Don't ask again"
	onSecondary={() => void sidebar.confirmWithoutAskingAgain()}
	onCancel={sidebar.cancel}
	onConfirm={() => void sidebar.confirm()}
/>

<ConfirmActionModal
	open={confirmation?.kind === 'terminal'}
	title="Delete chat?"
	description="This will terminate this chat's terminal and every program started from it. This cannot be undone."
	confirmLabel="Delete chat"
	onCancel={sidebar.cancel}
	onConfirm={() => void sidebar.confirm()}
/>
