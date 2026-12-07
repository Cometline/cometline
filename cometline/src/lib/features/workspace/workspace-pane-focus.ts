export type WorkspaceOwnedPane = 'web' | 'terminal';
export type WorkspaceFocusTarget = 'address' | 'filter' | 'panel';

export function isWorkspaceOwnedPane(pane: string): pane is WorkspaceOwnedPane {
	return pane === 'web' || pane === 'terminal';
}

export function isComposerContextChipTarget(node: EventTarget | null): boolean {
	if (!(node instanceof Element)) return false;
	return Boolean(node.closest('.message-context-chips'));
}

export function shouldClaimChatPaneFromMainPointer(target: EventTarget | null): boolean {
	return !isComposerContextChipTarget(target);
}

/**
 * Park focus from current panel content, not from a stale "request" flag.
 * Electron often steals focus after the address request was already marked done.
 */
export function resolveWorkspaceFocusTarget(opts: {
	focusedPane: string;
	showContentSearch: boolean;
	addressEditing: boolean;
	isBlankTab: boolean;
	showWebview: boolean;
	showBrowseFilter: boolean;
	hasFilePreview: boolean;
}): WorkspaceFocusTarget {
	if (opts.focusedPane === 'terminal') return 'panel';
	if (opts.showContentSearch && (opts.isBlankTab || opts.addressEditing)) return 'address';
	if (opts.showBrowseFilter && !opts.hasFilePreview) return 'filter';
	return 'panel';
}
