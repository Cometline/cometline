export type GitFileStageState = {
	xy?: string;
	untracked: boolean;
	staged: boolean;
};

/**
 * True when the working tree (or untracked) side still has changes to stage.
 * Uses porcelain `xy`: index char is [0], worktree char is [1].
 */
export function hasUnstagedSide(file: GitFileStageState): boolean {
	if (file.untracked) return true;
	const xy = file.xy ?? '';
	if (xy.length < 2) return !file.staged;
	return xy[1] !== ' ' && xy[1] !== '?';
}

export function canStageGitFile(file: GitFileStageState | null | undefined): boolean {
	return Boolean(file && hasUnstagedSide(file));
}

export function canUnstageGitFile(file: GitFileStageState | null | undefined): boolean {
	return Boolean(file?.staged);
}
