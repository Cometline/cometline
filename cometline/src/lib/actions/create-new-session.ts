import { createSession } from '#lib/client/cometmind.js';
import { activeSpaceId } from '#lib/space-id.js';
import { modelStore } from '#lib/stores/model.svelte.js';
import { sessionStore } from '#lib/stores/session.svelte.js';
import { settingsStore } from '#lib/stores/settings.svelte.js';
import { shellStore } from '#lib/stores/shell.svelte.js';
import { sessionVisitHistory } from '#lib/stores/session-visit-history.svelte.js';
import type { Session } from '#lib/types.js';

export async function createNewSession(
	workspacePath?: string,
	useSelectedModel = false
): Promise<Session> {
	const owner = activeSpaceId();
	if (modelStore.options.length === 0) {
		await settingsStore.load();
	}
	if (!useSelectedModel || !modelStore.selected) modelStore.selectDefault();
	const model = modelStore.selected;
	if (!model) {
		throw new Error('Select a default model in Settings before starting a new chat.');
	}

	if (activeSpaceId() !== owner) throw new Error('The active space has changed.');
	const session = await createSession({
		workspace_path: workspacePath || shellStore.defaultWorkspacePath,
		provider_id: model.providerId,
		model_id: model.modelId
	});
	if (activeSpaceId() !== owner) throw new Error('The active space has changed.');
	sessionStore.appendSession(session);
	shellStore.commitActiveWorkspace(session.workspace_path);
	sessionVisitHistory.recordVisit(session.id);
	return session;
}
