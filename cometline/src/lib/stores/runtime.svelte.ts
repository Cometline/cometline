import { BASE_URL } from '#lib/client/transport.js';

const FAST_POLL_INTERVAL_MS = 1000;
const STEADY_POLL_INTERVAL_MS = 10_000;
const CONNECTING_GRACE_ATTEMPTS = 30;

type Status = 'connecting' | 'ready' | 'error';

function createConnectionState() {
	let status = $state<Status>('connecting');
	let message = $state('');
	let timer: ReturnType<typeof setTimeout> | null = null;
	let failedAttempts = 0;
	let polling = false;
	let checkInFlight = false;

	function applyFailure(nextMessage: string) {
		failedAttempts += 1;
		message = nextMessage;

		if (status === 'ready') {
			status = 'error';
			return;
		}

		if (status === 'error') {
			return;
		}

		if (failedAttempts >= CONNECTING_GRACE_ATTEMPTS) {
			status = 'error';
		}
	}

	async function check() {
		try {
			const res = await fetch(`${BASE_URL}/api/v1/health`, {
				method: 'GET',
				cache: 'no-store'
			});
			if (res.ok) {
				status = 'ready';
				message = '';
				failedAttempts = 0;
			} else {
				applyFailure(`Health check returned ${res.status}`);
			}
		} catch (err) {
			applyFailure(err instanceof Error ? err.message : 'Cannot reach CometMind');
		}
	}

	function reconnect() {
		status = 'connecting';
		message = '';
		failedAttempts = 0;
	}

	function pollInterval() {
		return status === 'ready' ? STEADY_POLL_INTERVAL_MS : FAST_POLL_INTERVAL_MS;
	}

	function scheduleNext() {
		if (!polling || timer) return;
		timer = setTimeout(() => {
			timer = null;
			void runScheduledCheck();
		}, pollInterval());
	}

	async function runScheduledCheck() {
		if (!polling || checkInFlight) return;
		checkInFlight = true;
		try {
			await check();
		} finally {
			checkInFlight = false;
			scheduleNext();
		}
	}

	function startPolling() {
		if (polling) return;
		polling = true;
		void runScheduledCheck();
	}

	function stopPolling() {
		polling = false;
		if (timer) {
			clearTimeout(timer);
			timer = null;
		}
	}

	return {
		get status() {
			return status;
		},
		get message() {
			return message;
		},
		startPolling,
		stopPolling,
		check,
		reconnect
	};
}

export const connectionState = createConnectionState();
