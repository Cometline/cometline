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
			getLogPath: () => path.join(dir, 'log')
		});
		lifecycle.start();
		lifecycle.start();
		try {
			await vi.waitFor(
				() =>
					expect(fs.readFileSync(starts, 'utf8')).toBe(
						`serve --port 7700 --watch-parent --client-token-fd 3 marked ${lifecycle.clientToken}\n`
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
