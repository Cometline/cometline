export const DEFAULT_SESSION_TITLE = 'New Chat';

export function sessionDisplayTitle(title: string | null | undefined): string {
	const trimmed = title?.trim();
	return trimmed || DEFAULT_SESSION_TITLE;
}
