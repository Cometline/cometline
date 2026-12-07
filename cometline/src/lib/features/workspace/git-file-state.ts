export type GitFileStageState = {
	xy?: string;
	untracked: boolean;
	staged: boolean;
};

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
