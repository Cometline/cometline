import { onPersonasChanged } from '#lib/personas/changes.js';
import {
	personaApi,
	type PersonaActionResult,
	type PersonaApi,
	type SoulReview
} from './persona-api';
import { createReplyGuard } from './persona-sync';

let reviews = $state.raw<SoulReview[]>([]);
const guard = createReplyGuard();
let watchers = 0;
let detach: (() => void) | undefined;

async function refresh() {
	const isCurrent = guard.restart();
	let next: SoulReview[] = [];
	try {
		next = await personaApi.listSoulReviews();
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
		const stop = onPersonasChanged(reload);
		detach = () => {
			window.removeEventListener('focus', reload);
			stop();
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
	action: (api: PersonaApi) => Promise<PersonaActionResult>
) {
	try {
		const result = await action(personaApi);
		return result.ok ? '' : result.error;
	} catch (error) {
		return error instanceof Error ? error.message : String(error);
	} finally {
		await refresh();
	}
}
