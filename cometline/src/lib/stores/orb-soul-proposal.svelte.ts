import type {
	OrbSoulHistoryEntry,
	OrbSoulProposalState
} from '#lib/electron-api.js';

function createOrbSoulProposalStore() {
	let state = $state<OrbSoulProposalState | null>(null);
	let history = $state<OrbSoulHistoryEntry[]>([]);
	let busy = $state(false);
	let loaded = $state(false);

	async function refresh() {
		if (!window.electronAPI?.getOrbSoulProposal) return;
		try {
			state = await window.electronAPI.getOrbSoulProposal();
			history = (await window.electronAPI.listOrbSoulHistory?.()) ?? [];
			loaded = true;
		} catch {
			/* ignore */
		}
	}

	function hasProposal() {
		return Boolean(state && state.ok && state.hasProposal);
	}

	async function approve() {
		if (!window.electronAPI?.approveOrbSoulProposal) return { ok: false as const, error: '' };
		busy = true;
		try {
			const result = await window.electronAPI.approveOrbSoulProposal();
			if (result.ok) await refresh();
			return result;
		} finally {
			busy = false;
		}
	}

	async function reject() {
		if (!window.electronAPI?.rejectOrbSoulProposal) return;
		busy = true;
		try {
			await window.electronAPI.rejectOrbSoulProposal();
			await refresh();
		} finally {
			busy = false;
		}
	}

	async function restoreHistory(id: string) {
		if (!window.electronAPI?.restoreOrbSoulHistory) {
			return { ok: false as const, error: 'Restore is only available in the desktop app.' };
		}
		busy = true;
		try {
			const result = await window.electronAPI.restoreOrbSoulHistory(id);
			if (result.ok) await refresh();
			return result;
		} finally {
			busy = false;
		}
	}

	return {
		get state() {
			return state;
		},
		get history() {
			return history;
		},
		get busy() {
			return busy;
		},
		get loaded() {
			return loaded;
		},
		get hasProposal() {
			return hasProposal();
		},
		refresh,
		approve,
		reject,
		restoreHistory
	};
}

export const orbSoulProposalStore = createOrbSoulProposalStore();