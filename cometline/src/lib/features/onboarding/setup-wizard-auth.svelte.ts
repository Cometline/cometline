import { providerAuth } from '#lib/provider-auth/sign-in.svelte.js';

// Codex/xAI browser-session auth state (mirrors SettingsProvidersPanel).
type CodexAuthStatus = {
	authenticated: boolean;
	authPath: string;
	accountID?: string;
	error?: string;
};

type XaiAuthStatus = {
	authenticated: boolean;
	authPath: string;
	error?: string;
};

/** Runs one check at a time. `fresh` waits out a check already running and asks again. */
function singleCheck(run: () => Promise<void>) {
	let running: Promise<void> | undefined;
	return async (fresh = false) => {
		if (running) {
			await running;
			if (!fresh) return;
			if (running) return running;
		}
		running = run().finally(() => (running = undefined));
		await running;
	};
}

export function createSetupWizardAuth() {
	let codexAuthStatus = $state<CodexAuthStatus | undefined>();
	let checkingCodexAuth = $state(false);
	let startingCodexLogin = $state(false);
	let xaiAuthStatus = $state<XaiAuthStatus | undefined>();
	let checkingXaiAuth = $state(false);
	let startingXaiLogin = $state(false);

	const checkCodex = singleCheck(async () => {
		checkingCodexAuth = true;
		try {
			codexAuthStatus = await providerAuth.getCodexAuthStatus();
		} finally {
			checkingCodexAuth = false;
		}
	});
	const refreshCodexAuthStatus = () => checkCodex();

	async function startCodexLogin() {
		if (startingCodexLogin) return;
		startingCodexLogin = true;
		try {
			await providerAuth.startCodexLogin();
			await checkCodex(true);
		} catch (err) {
			codexAuthStatus = {
				authenticated: false,
				authPath: '',
				error: err instanceof Error ? err.message : 'Failed to start Codex login.'
			};
		} finally {
			startingCodexLogin = false;
		}
	}

	const checkXai = singleCheck(async () => {
		checkingXaiAuth = true;
		try {
			xaiAuthStatus = await providerAuth.getXaiAuthStatus();
		} finally {
			checkingXaiAuth = false;
		}
	});
	const refreshXaiAuthStatus = () => checkXai();

	async function startXaiLogin() {
		if (startingXaiLogin) return;
		startingXaiLogin = true;
		try {
			await providerAuth.startXaiLogin();
			await checkXai(true);
		} catch (err) {
			xaiAuthStatus = {
				authenticated: false,
				authPath: '',
				error: err instanceof Error ? err.message : 'Failed to start Grok login.'
			};
		} finally {
			startingXaiLogin = false;
		}
	}

	return {
		get codexAuthStatus() {
			return codexAuthStatus;
		},
		get checkingCodexAuth() {
			return checkingCodexAuth;
		},
		get startingCodexLogin() {
			return startingCodexLogin;
		},
		get xaiAuthStatus() {
			return xaiAuthStatus;
		},
		get checkingXaiAuth() {
			return checkingXaiAuth;
		},
		get startingXaiLogin() {
			return startingXaiLogin;
		},
		refreshCodexAuthStatus,
		startCodexLogin,
		refreshXaiAuthStatus,
		startXaiLogin
	};
}

export type SetupWizardAuth = ReturnType<typeof createSetupWizardAuth>;
