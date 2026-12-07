export const WORKSPACE_PANEL_MIN_WIDTH = 320;

export const WORKSPACE_PANEL_MAX_RATIO = 2 / 3;

/** Matches the CSS default `--workspace-panel-width: 50vw` when nothing is persisted. */
export const WORKSPACE_PANEL_DEFAULT_RATIO = 0.5;

export const COLLAPSED_MAIN_MIN_WIDTH = 72;

/**
 * Minimum main-pane width when the sidebar (or fullscreen chrome) is visible,
 * so the hero composer stays usable instead of being clipped at a 2/3 workspace panel.
 */
export const MAIN_PANEL_USABLE_MIN = 400;

export type WorkspacePanelWidthChrome = {
	sidebarOpen: boolean;
	fullscreen: boolean;
};

export type WorkspacePanelSizePrefs = {
	/** Preferred fraction of the content row. 0 means unset. */
	workspacePanelRatio: number;
	/** Legacy / last-applied absolute width in px. 0 means unset. */
	workspacePanelWidth: number;
};

function mainPaneReservation(chrome: WorkspacePanelWidthChrome): number {
	if (chrome.sidebarOpen || chrome.fullscreen) return MAIN_PANEL_USABLE_MIN;
	return COLLAPSED_MAIN_MIN_WIDTH;
}

export function workspacePanelMaxWidth(
	rowWidth: number,
	chrome: WorkspacePanelWidthChrome
): number {
	const byRatio = Math.floor(rowWidth * WORKSPACE_PANEL_MAX_RATIO);
	const byMain = Math.max(0, rowWidth - mainPaneReservation(chrome));
	return Math.min(byRatio, byMain);
}

export function clampWorkspacePanelWidth(
	width: number,
	rowWidth: number,
	chrome: WorkspacePanelWidthChrome
): number {
	const max = workspacePanelMaxWidth(rowWidth, chrome);
	return Math.min(Math.max(width, WORKSPACE_PANEL_MIN_WIDTH), max);
}

export function clampWorkspacePanelRatio(ratio: number): number {
	if (!Number.isFinite(ratio) || ratio <= 0) return WORKSPACE_PANEL_DEFAULT_RATIO;
	return Math.min(Math.max(ratio, 0), WORKSPACE_PANEL_MAX_RATIO);
}

export function widthToRatio(width: number, rowWidth: number): number {
	if (!(rowWidth > 0) || !Number.isFinite(width)) return WORKSPACE_PANEL_DEFAULT_RATIO;
	return clampWorkspacePanelRatio(width / rowWidth);
}

export function resolveWorkspacePanelRatio(
	prefs: WorkspacePanelSizePrefs,
	_rowWidth: number
): number {
	if (prefs.workspacePanelRatio > 0) return clampWorkspacePanelRatio(prefs.workspacePanelRatio);
	return WORKSPACE_PANEL_DEFAULT_RATIO;
}

export function widthFromRatio(
	ratio: number,
	rowWidth: number,
	chrome: WorkspacePanelWidthChrome
): number {
	const preferred = Math.round(rowWidth * clampWorkspacePanelRatio(ratio));
	return clampWorkspacePanelWidth(preferred, rowWidth, chrome);
}
