import * as runtime from '#lib/client/settings.js';
import { OLLAMA_DEFAULT_NATIVE_BASE, OLLAMA_DOWNLOAD_URL } from './catalog';

export type OllamaHealthResult = {
	ok: boolean;
	state: 'healthy' | 'missing' | 'unreachable' | string;
	baseURL: string;
	version?: string;
	error?: string;
};

export type OllamaInstalledModel = {
	name: string;
	size?: number;
	digest?: string;
	modifiedAt?: string;
};

export type OllamaPullProgress = {
	model: string;
	status: string;
	total?: number;
	completed?: number;
	percent?: number;
	done?: boolean;
};

type WireModel = { name: string; size?: number; digest?: string; modified_at?: string };

const installed = (models: WireModel[] = []): OllamaInstalledModel[] =>
	models.map(({ modified_at, ...model }) => ({ ...model, modifiedAt: modified_at }));

const listeners = new Set<(payload: OllamaPullProgress) => void>();

export async function checkOllamaHealth(
	baseURL = OLLAMA_DEFAULT_NATIVE_BASE
): Promise<OllamaHealthResult> {
	const { base_url, ...health } = await runtime.getOllamaHealth(baseURL);
	return { ...health, baseURL: base_url };
}

export async function listOllamaModels(baseURL = OLLAMA_DEFAULT_NATIVE_BASE) {
	const list = await runtime.listOllamaModels(baseURL);
	return { baseURL: list.base_url, models: installed(list.models) };
}

export async function pullOllamaModel(payload: {
	baseURL?: string;
	catalogId?: string;
	modelName?: string;
}) {
	const result = await runtime.pullOllamaModel(
		{
			base_url: payload.baseURL || OLLAMA_DEFAULT_NATIVE_BASE,
			catalog_id: payload.catalogId,
			model: payload.modelName
		},
		({ model = '', status = '', total, completed, percent, done }) => {
			for (const listener of listeners) {
				listener({ model, status, total, completed, percent, done });
			}
		}
	);
	return { model: result.model ?? '', models: installed(result.models) };
}

export async function cancelOllamaPull() {
	return runtime.cancelOllamaPull();
}

export function onOllamaPullProgress(callback: (payload: OllamaPullProgress) => void) {
	listeners.add(callback);
	return () => {
		listeners.delete(callback);
	};
}

export async function openOllamaDownloadPage() {
	const open = typeof window !== 'undefined' ? window.electronAPI?.openExternal : undefined;
	if (!open) {
		window.open(OLLAMA_DOWNLOAD_URL, '_blank', 'noopener,noreferrer');
		return;
	}
	await open(OLLAMA_DOWNLOAD_URL);
}

export function formatBytes(bytes: number | undefined): string {
	if (bytes == null || !Number.isFinite(bytes) || bytes <= 0) return '';
	const units = ['B', 'KB', 'MB', 'GB', 'TB'];
	let value = bytes;
	let unit = 0;
	while (value >= 1024 && unit < units.length - 1) {
		value /= 1024;
		unit += 1;
	}
	return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}
