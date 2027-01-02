import * as api from '#lib/generated/cometmind-api/index.js';
import type { MCPServerConfig } from '#lib/cometmind-settings.js';
import type { ProviderConfig, ProviderSettings } from '#lib/types.js';
import { authHeaders } from './client-token';
import { BASE_URL, request } from './transport';

/** The part of the settings document CometMind owns. */
export type RuntimeSettings = Pick<
	ProviderSettings,
	'providers' | 'defaultProviderId' | 'defaultModelId' | 'cometmind'
>;

export type RuntimeApplyAction = api.RuntimeSettingsResult['action'];
export type RuntimeReloadOutcome = api.RuntimeApplyOutcome;
/** The only save whose action ignores the diff: first-run setup always restarts CometMind. */
export type SettingsApplyException = NonNullable<api.PatchRuntimeSettingsRequest['exception']>;
export type GatewayStatus = api.GatewayStatus;

export interface RuntimeSnapshot {
	settings: Partial<RuntimeSettings>;
	revision: string;
}

export interface RuntimeSaveResult extends RuntimeSnapshot {
	action: RuntimeApplyAction;
	reload: RuntimeReloadOutcome | null;
}

type Doc = Record<string, unknown>;

const snapshot = (s: api.RuntimeSettingsSnapshot): RuntimeSnapshot => ({
	settings: s.settings as Partial<RuntimeSettings>,
	revision: s.revision
});

export async function getRuntimeSettings(): Promise<RuntimeSnapshot> {
	return snapshot(await request(api.getRuntimeSettings()));
}

export async function patchRuntimeSettings(
	patch: Doc,
	exception?: SettingsApplyException
): Promise<RuntimeSaveResult> {
	const res = await request(
		api.patchRuntimeSettings({ body: { patch, ...(exception ? { exception } : {}) } })
	);
	return { ...snapshot(res), action: res.action, reload: res.reload ?? null };
}

export async function fetchProviderModels(
	provider: Pick<ProviderConfig, 'id' | 'method' | 'baseURL' | 'apiKey'>
): Promise<string[]> {
	const res = await request(
		api.fetchProviderModels({
			body: {
				provider_id: provider.id,
				method: provider.method,
				base_url: provider.baseURL,
				api_key: provider.apiKey
			}
		})
	);
	return res.models;
}

export async function previewCursorMcpImport(existingIds: string[]): Promise<MCPServerConfig[]> {
	const res = await request(api.previewCursorMcpImport({ body: { existing_ids: existingIds } }));
	return res.servers as unknown as MCPServerConfig[];
}

export async function listGateways(): Promise<GatewayStatus[]> {
	return (await request(api.listGateways())).gateways;
}

export const getOllamaHealth = (baseURL: string) =>
	request(api.getOllamaHealth({ query: { base_url: baseURL } }));

export const listOllamaModels = (baseURL: string) =>
	request(api.listOllamaModels({ query: { base_url: baseURL } }));

export const cancelOllamaPull = () => request(api.cancelOllamaPull());

/** Downloads a model, reporting progress, and resolves with the final event. */
export async function pullOllamaModel(
	body: api.OllamaPullRequest,
	onProgress: (event: api.OllamaPullEvent) => void
): Promise<api.OllamaPullEvent> {
	const res = await fetch(`${BASE_URL}/api/v1/ollama/pulls`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
		body: JSON.stringify(body)
	});
	if (!res.ok || !res.body) throw new Error(`Ollama pull failed: HTTP ${res.status}`);
	const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
	let buffer = '';
	for (;;) {
		const { done, value } = await reader.read();
		if (done) throw new Error('Ollama pull ended unexpectedly');
		buffer += value;
		const lines = buffer.split('\n');
		buffer = lines.pop() ?? '';
		for (const line of lines) {
			if (!line.startsWith('data:')) continue;
			const event = JSON.parse(line.slice(5)) as api.OllamaPullEvent;
			if (event.type === 'error') throw new Error(event.error || 'Ollama pull failed');
			if (event.type === 'result') return event;
			onProgress(event);
		}
	}
}
