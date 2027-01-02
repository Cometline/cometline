import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createProviderAuth } from './provider-auth.js';

const temporaryDirectories: string[] = [];

afterEach(() => {
	for (const directory of temporaryDirectories.splice(0)) {
		fs.rmSync(directory, { force: true, recursive: true });
	}
});

function createDomain(homeDirectory: string, fetchMock: typeof fetch) {
	return createProviderAuth({
		fs,
		path,
		http,
		crypto,
		fetch: fetchMock,
		platform: { homedir: () => homeDirectory, environment: {} },
		window: {
			openExternal: vi.fn(async () => undefined),
			showMessageBox: vi.fn(async () => undefined)
		}
	});
}

describe('provider auth domain', () => {
	it('uses the injected platform home for Codex status', () => {
		const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cometline-provider-auth-'));
		temporaryDirectories.push(home);
		const domain = createDomain(home, vi.fn() as unknown as typeof fetch);
		const codexDirectory = path.join(home, '.codex');
		fs.mkdirSync(codexDirectory, { recursive: true });
		fs.writeFileSync(
			path.join(codexDirectory, 'auth.json'),
			JSON.stringify({
				auth_mode: 'chatgpt',
				tokens: { access_token: 'token', account_id: 'account' }
			})
		);
		expect(domain.getCodexAuthStatus()).toMatchObject({
			authenticated: true,
			accountID: 'account'
		});
		expect(domain.getXaiAuthStatus()).toMatchObject({ authenticated: false });
	});
});
