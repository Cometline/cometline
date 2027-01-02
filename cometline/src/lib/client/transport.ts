import { client } from '#lib/generated/cometmind-api/client.gen.js';

export const BASE_URL = 'http://127.0.0.1:7700';

client.setConfig({ baseUrl: BASE_URL });

export class CometMindApiError extends Error {
	status: number;
	code: string;

	constructor(status: number, code: string, message: string) {
		super(message);
		this.name = 'CometMindApiError';
		this.status = status;
		this.code = code;
	}
}

type ApiResult<T> = { data?: T; error?: unknown; response?: Response };

/** Resolves with the response body, or throws a CometMindApiError carrying the server's message. */
export async function request<T>(pending: Promise<ApiResult<T>>): Promise<T> {
	const { data, error, response } = await pending;
	if (response?.ok) return data as T;
	if (!response) throw error instanceof Error ? error : new Error('Cannot reach CometMind');
	const detail = (error as { error?: { code?: string; message?: string } | string } | undefined)
		?.error;
	const message = typeof detail === 'string' ? detail : detail?.message;
	const code = typeof detail === 'string' ? '' : (detail?.code ?? '');
	throw new CometMindApiError(response.status, code, message || `HTTP ${response.status}`);
}
