<script lang="ts">
	import { createSessionPhase } from './session-phase.svelte';

	let { sessionId }: { sessionId: string } = $props();

	const phase = createSessionPhase({
		getSessionId: () => sessionId,
		abortFlights: () => {}
	});

	$effect.pre(() => {
		phase.onSession(sessionId);
	});
</script>

<div
	data-testid="session-phase"
	data-visible={phase.hasVisibleConversation}
	data-flight-done={phase.firstTurnFlightDone}
	data-handoff={phase.firstTurnHandoffPending}
	data-synced={phase.snapshotSynced}
	data-awaiting={phase.awaitingFirstAssistant}
></div>
