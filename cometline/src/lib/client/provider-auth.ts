import * as api from '#lib/generated/cometmind-api/index.js';
import { request } from './transport';

export type SignInProvider = 'codex' | 'xai';
export type SignInFlow = api.ProviderAuthFlow;
export type SignInMethod = SignInFlow['method'];

export interface SignInStatus {
	authenticated: boolean;
	accountID?: string;
	error?: string;
}

export async function getSignInStatus(provider: SignInProvider): Promise<SignInStatus> {
	const s = await request(api.getProviderAuthStatus({ path: { provider } }));
	return { authenticated: s.authenticated, accountID: s.account_id, error: s.message };
}

export const startSignIn = (provider: SignInProvider, method: SignInMethod) =>
	request(api.startProviderAuthFlow({ path: { provider }, body: { method } }));

const at = (f: SignInFlow) => ({ provider: f.provider, flowId: f.id });

export const getSignIn = (f: SignInFlow) => request(api.getProviderAuthFlow({ path: at(f) }));

export const cancelSignIn = (f: SignInFlow) => request(api.cancelProviderAuthFlow({ path: at(f) }));

export const submitSignInRedirect = (f: SignInFlow, redirectUrl: string) =>
	request(api.submitProviderAuthRedirect({ path: at(f), body: { redirect_url: redirectUrl } }));
