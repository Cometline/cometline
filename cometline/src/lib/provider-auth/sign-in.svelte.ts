import {
	cancelSignIn,
	getSignIn,
	getSignInStatus,
	startSignIn,
	submitSignInRedirect,
	type SignInFlow,
	type SignInMethod,
	type SignInProvider,
	type SignInStatus
} from '#lib/client/provider-auth.js';
import { CometMindApiError } from '#lib/client/transport.js';
import { openExternalLink } from '#lib/external-link.js';

const POLL_MS = 1500;
const DONE: Record<SignInProvider, string> = {
	codex: 'Signed in with ChatGPT. You can fetch Codex models now.',
	xai: 'Signed in with Grok subscription. You can fetch xAI models now.'
};

type Active = {
	provider: SignInProvider;
	resolve: (r: { started: boolean; message: string }) => void;
	reject: (e: Error) => void;
};

let active: Active | null = null;
let flow = $state.raw<SignInFlow | null>(null);
let error = $state('');
let busy = $state(false);
let timer: ReturnType<typeof setTimeout> | undefined;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Whether the browser likely runs on the CometMind host and can reach its callback. */
export function onLocalHost() {
	return ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) || !!window.electronAPI;
}

function finish(outcome: Error | 'done' | 'cancelled') {
	const current = active;
	if (!current) return;
	clearTimeout(timer);
	active = null;
	flow = null;
	error = '';
	busy = false;
	if (outcome instanceof Error) current.reject(outcome);
	else if (outcome === 'done')
		current.resolve({ started: true, message: DONE[current.provider] });
	else current.resolve({ started: false, message: '' });
}

function adopt(next: SignInFlow) {
	if (next.status === 'succeeded') return finish('done');
	if (next.status === 'cancelled') return finish('cancelled');
	if (next.status === 'failed') return finish(new Error(next.error || 'Sign-in failed.'));
	if (JSON.stringify(next) !== JSON.stringify(flow)) flow = next;
}

function schedule() {
	clearTimeout(timer);
	const polled = flow;
	if (!polled) return;
	timer = setTimeout(async () => {
		try {
			const next = await getSignIn(polled);
			if (flow?.id !== polled.id) return;
			adopt(next);
		} catch (e) {
			if (flow?.id !== polled.id) return;
			// A restarted CometMind forgets its flows; other failures may pass.
			if (e instanceof CometMindApiError && e.status < 500)
				return finish(new Error('Sign-in was interrupted. Try again.'));
		}
		schedule();
	}, POLL_MS);
}

async function begin(method: SignInMethod) {
	const current = active;
	if (!current) return;
	clearTimeout(timer);
	flow = null;
	error = '';
	busy = true;
	try {
		const next = await startSignIn(current.provider, method);
		if (active !== current) {
			void cancelSignIn(next).catch(() => {});
			return;
		}
		busy = false;
		adopt(next);
		schedule();
		// Browsers block windows opened after a wait, so only the desktop app opens it.
		if (window.electronAPI && next.method === 'browser') openExternalLink(next.url);
	} catch (e) {
		if (active !== current) return;
		busy = false;
		if (current.provider === 'codex') error = message(e);
		else finish(new Error(message(e)));
	}
}

let provider = $state<SignInProvider | null>(null);
let method = $state<SignInMethod>('browser');

function signIn(p: SignInProvider) {
	cancel();
	provider = p;
	method = p === 'codex' && onLocalHost() ? 'browser' : 'device';
	return new Promise<{ started: boolean; message: string }>((resolve, reject) => {
		active = {
			provider: p,
			resolve: (r) => {
				provider = null;
				resolve(r);
			},
			reject: (e) => {
				provider = null;
				reject(e);
			}
		};
		void begin(method);
	});
}

function cancel() {
	if (flow) void cancelSignIn(flow).catch(() => {});
	finish('cancelled');
}

/** State and actions of the sign-in dialog. */
export const signInDialog = {
	get provider() {
		return provider;
	},
	get method() {
		return method;
	},
	get flow() {
		return flow;
	},
	get error() {
		return error;
	},
	get busy() {
		return busy;
	},
	cancel,
	use(next: SignInMethod) {
		method = next;
		void begin(next);
	},
	async submit(redirectUrl: string) {
		const current = flow;
		if (!current || busy) return;
		busy = true;
		error = '';
		try {
			const next = await submitSignInRedirect(current, redirectUrl);
			if (flow?.id === current.id) adopt(next);
		} catch (e) {
			if (flow?.id === current.id) error = message(e);
		} finally {
			if (flow?.id === current.id) busy = false;
		}
	}
};

type Status = SignInStatus & { authPath: string };

async function status(p: SignInProvider): Promise<Status> {
	try {
		return { ...(await getSignInStatus(p)), authPath: '' };
	} catch (e) {
		return { authenticated: false, authPath: '', error: message(e) };
	}
}

/**
 * Subscription sign-in through CometMind. Each login call shows the sign-in
 * dialog and settles when the flow ends; a cancelled flow has started=false.
 */
export const providerAuth = {
	getCodexAuthStatus: () => status('codex'),
	startCodexLogin: () => signIn('codex'),
	getXaiAuthStatus: () => status('xai'),
	startXaiLogin: () => signIn('xai')
};
