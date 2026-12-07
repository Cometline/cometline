import { shellStore } from '#lib/stores/shell.svelte.js';
import type { FileRevealRange } from '#lib/features/workspace/workspace-panel-state.js';

export function openWorkspaceFilePreview(
	relativePath: string,
	reveal?: FileRevealRange | null
): void {
	const clean = relativePath.trim();
	if (!clean) return;
	void shellStore.openFilePreviewForActive(clean, reveal ?? undefined);
}
