import type FirstTurnFlight from '#lib/features/chat/components/FirstTurnFlight.svelte';
import type UserBubbleFlight from '#lib/features/chat/components/UserBubbleFlight.svelte';
import type { FirstTurnFlight as TurnFlight } from '#lib/stores/chat.svelte.js';
import type { createSessionPhase } from '#lib/features/chat/session-phase.svelte.js';

type SessionPhase = ReturnType<typeof createSessionPhase>;

export function createChatViewFlight(deps: {
	getCompact: () => boolean;
	getPhase: () => SessionPhase;
	getUserBubbleFlight: () => UserBubbleFlight | undefined;
	getFirstTurnFlight: () => FirstTurnFlight | undefined;
}) {
	let flightAbortController = $state<AbortController | null>(null);

	function startFlight() {
		flightAbortController?.abort();
		flightAbortController = new AbortController();
		return flightAbortController;
	}

	function finishFlight(controller: AbortController) {
		if (flightAbortController === controller) flightAbortController = null;
	}

	function abortFlights() {
		flightAbortController?.abort();
		flightAbortController = null;
		deps.getFirstTurnFlight()?.cancel();
		deps.getUserBubbleFlight()?.dismissParticle();
	}

	function playFirstTurn({ text, images, stageUser, revealStagedUser }: TurnFlight) {
		const phase = deps.getPhase();
		const userBubbleFlight = deps.getUserBubbleFlight();
		const firstTurnFlight = deps.getFirstTurnFlight();
		if (deps.getCompact()) {
			phase.setAwaitingFirstAssistant(true);
			phase.setFirstTurnFlightDone(true);
			phase.setFirstTurnHandoffPending(false);
			if (!userBubbleFlight) {
				stageUser(text, images);
				revealStagedUser();
				return;
			}
			const compactUserItemId = stageUser(text, images);
			const flight = startFlight();
			return userBubbleFlight
				.runAsync(text, images, {
					origin: 'above-composer',
					skipStage: true,
					targetUserId: compactUserItemId,
					signal: flight.signal
				})
				.then(() => undefined)
				.finally(() => finishFlight(flight));
		}
		phase.setAwaitingFirstAssistant(true);
		phase.setFirstTurnFlightDone(false);
		phase.setFirstTurnHandoffPending(true);
		if (!firstTurnFlight) {
			phase.setFirstTurnFlightDone(true);
			phase.setFirstTurnHandoffPending(false);
			stageUser(text, images);
			revealStagedUser();
			return;
		}
		const flight = startFlight();
		return firstTurnFlight
			?.runAsync(text, images, {
				stageUser,
				revealStagedUser,
				signal: flight.signal
			})
			.catch((error) => {
				phase.setFirstTurnFlightDone(true);
				phase.setFirstTurnHandoffPending(false);
				throw error;
			})
			.finally(() => finishFlight(flight));
	}

	return { playFirstTurn, abortFlights };
}
