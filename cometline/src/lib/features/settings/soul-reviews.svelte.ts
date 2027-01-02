import type { ElectronAPI, SoulReview } from '#lib/electron-api.js';
import { createReplyGuard } from './persona-sync';

let reviews = $state.raw<SoulReview[]>([]);
const guard = createReplyGuard();
let watchers = 0;
let detach: (() => void) | undefined;

async function refresh() {
	const isCurrent = guard.restart();
	let next: SoulReview[] = [];
	try {
		next = (await window.electronAPI?.listSoulReviews?.()) ?? [];
	} catch {
		/* an unreadable list shows nothing to review */
	}
	if (isCurrent()) reviews = next;
}

export function soulReviews() {
	return reviews;
}

export function soulProposalPending() {
	return reviews.some((review) => review.proposal);
}

/** Keeps the shared review list fresh until the returned function is called. */
export function watchSoulReviews() {
	watchers += 1;
	if (watchers === 1) {
		const reload = () => void refresh();
		window.addEventListener('focus', reload);
		const stopReviews = window.electronAPI?.onSoulReviewsChanged?.(reload);
		const stopSettings = window.electronAPI?.onProviderSettingsChanged?.(reload);
		detach = () => {
			window.removeEventListener('focus', reload);
			stopReviews?.();
			stopSettings?.();
		};
	}
	void refresh();
	let active = true;
	return () => {
		if (!active) return;
		active = false;
		watchers -= 1;
		if (watchers === 0) detach?.();
	};
}

/** Runs one review action and returns its error message, or '' on success. */
export async function runSoulReviewAction(
	action: (api: ElectronAPI) => Promise<{ ok: true } | { ok: false; error: string }>
) {
	if (!window.electronAPI) return '';
	try {
		const result = await action(window.electronAPI);
		return result.ok ? '' : result.error;
	} catch (error) {
		return error instanceof Error ? error.message : String(error);
	} finally {
		await refresh();
	}
}
