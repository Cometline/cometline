import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';

import type { PersonaDiscordGateway } from '../../../src/lib/types.js';
import { createCometMindLifecycle } from './cometmind-lifecycle.js';

let dir = '';
afterEach(() => {
	vi.restoreAllMocks();
	fs.rmSync(dir, { recursive: true, force: true });
});

it.skipIf(process.platform === 'win32')(
	'runs one gateway per enabled persona, restarts on change and stops the rest',
	async () => {
		vi.spyOn(console, 'log').mockImplementation(() => undefined);
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cometline-gateway-'));
		const binary = path.join(dir, 'cometmind');
		const starts = path.join(dir, 'starts');
		fs.writeFileSync(binary, `#!/bin/sh\necho "$6" >> "${starts}"\nexec sleep 30\n`, {
			mode: 0o755
		});
		const lifecycle = createCometMindLifecycle({
			context: { shouldSuppressSidecarRespawn: () => true } as never,
			resolveBinary: () => binary,
			providerEnv: () => ({ PATH: process.env.PATH }),
			getLogPath: () => path.join(dir, 'log'),
			getGatewayLogPath: () => path.join(dir, 'gateway.log')
		});
		const discord: PersonaDiscordGateway = {
			enabled: true,
			botToken: 'token',
			botTokenEnv: '',
			providerId: '',
			modelId: '',
			allowedUsers: [],
			allowedChannels: [],
			requireMention: true,
			workspacePath: ''
		};
		const sync = (preferences: Record<string, { discord?: PersonaDiscordGateway }>) =>
			lifecycle.syncDiscordGateway({ app: { personas: { preferences } } });
		const started = (count: number) =>
			vi.waitFor(
				() => {
					const lines = fs.readFileSync(starts, 'utf8').trim().split('\n');
					expect(lines).toHaveLength(count);
					return lines;
				},
				{ timeout: 5000 }
			);
		try {
			await sync({ orb: { discord }, kitty: { discord }, idle: {} });
			expect((await started(2)).sort()).toEqual(['kitty', 'orb']);
			await sync({ orb: { discord: { ...discord } }, kitty: { discord } });
			await sync({ orb: { discord: { ...discord, botToken: 'next' } }, kitty: {} });
			expect((await started(3))[2]).toBe('orb');
			expect(lifecycle.isGatewayRunning()).toBe(true);
			await sync({});
			expect(lifecycle.isGatewayRunning()).toBe(false);
		} finally {
			await sync({});
		}
	}
);
