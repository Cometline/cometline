let pending = $state(false);

export function orbSoulProposalPending() {
	return pending;
}

export async function refreshOrbSoulProposalPending() {
	if (!window.electronAPI?.getOrbSoulProposal) {
		pending = false;
		return null;
	}
	try {
		const state = await window.electronAPI.getOrbSoulProposal();
		pending = Boolean(state.ok && state.hasProposal);
		return state;
	} catch {
		pending = false;
		return null;
	}
}
