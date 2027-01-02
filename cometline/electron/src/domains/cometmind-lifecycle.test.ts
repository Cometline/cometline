import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';

import { createCometMindLifecycle } from './cometmind-lifecycle.js';

let dir = '';
afterEach(() => {
	vi.restoreAllMocks();
	fs.rmSync(dir, { recursive: true, force: true });
});

it.skipIf(process.platform === 'win32')(
	'starts the sidecar once, hands it a token over a pipe, and stops it',
	async () => {
		vi.spyOn(console, 'log').mockImplementation(() => undefined);
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cometline-sidecar-'));
		const binary = path.join(dir, 'cometmind');
		const starts = path.join(dir, 'starts');
		fs.writeFileSync(
			binary,
			`#!/bin/sh\nread -r token <&3\necho "$@ $MARK $token" >> "${starts}"\nenv >> "${starts}.env"\nexec sleep 30\n`,
			{
				mode: 0o755
			}
		);
		const lifecycle = createCometMindLifecycle({
			context: { shouldSuppressSidecarRespawn: () => true } as never,
			resolveBinary: () => binary,
			environment: () => ({ PATH: process.env.PATH, MARK: 'marked' }),
			getLogPath: () => path.join(dir, 'log'),
			createdDesktopSettings: () => true
		});
		lifecycle.start();
		lifecycle.start();
		try {
			await vi.waitFor(
				() =>
					expect(fs.readFileSync(starts, 'utf8')).toBe(
						`serve --port 7700 --watch-parent --client-token-fd 3 --created-desktop-settings marked ${lifecycle.clientToken}\n`
					),
				{ timeout: 5000 }
			);
			expect(lifecycle.clientToken).toMatch(/^[0-9a-f]{64}$/);
			await vi.waitFor(() =>
				expect(fs.readFileSync(`${starts}.env`, 'utf8')).toContain('MARK=marked')
			);
			expect(fs.readFileSync(`${starts}.env`, 'utf8')).not.toContain(lifecycle.clientToken);
		} finally {
			await lifecycle.stop();
		}
	}
);

it.skipIf(process.platform === 'win32')('reports a taken port and waits for a retry', async () => {
	vi.spyOn(console, 'log').mockImplementation(() => undefined);
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
	vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}'));
	dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cometline-sidecar-'));
	const binary = path.join(dir, 'cometmind');
	const tries = path.join(dir, 'tries');
	fs.writeFileSync(binary, `#!/bin/sh\necho x >> "${tries}"\nexit 98\n`, { mode: 0o755 });
	const onPortInUse = vi.fn();
	const lifecycle = createCometMindLifecycle({
		context: { shouldSuppressSidecarRespawn: () => false } as never,
		resolveBinary: () => binary,
		environment: () => ({ PATH: process.env.PATH }),
		getLogPath: () => path.join(dir, 'log'),
		onPortInUse,
		portRetryMs: 10
	});
	lifecycle.start();
	await vi.waitFor(() => expect(onPortInUse).toHaveBeenCalledTimes(1), { timeout: 5000 });
	expect(fs.readFileSync(tries, 'utf8').trim().split('\n')).toHaveLength(6);
	expect(lifecycle.portInUse()).toBe(true);
	expect(await lifecycle.waitForHealth()).toBe(false);
	fs.writeFileSync(binary, '#!/bin/sh\nexec sleep 30\n', { mode: 0o755 });
	lifecycle.start();
	try {
		expect(await lifecycle.waitForHealth()).toBe(true);
	} finally {
		await lifecycle.stop();
	}
});
