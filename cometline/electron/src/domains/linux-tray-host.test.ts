import { describe, expect, it } from 'vitest';
import { createLinuxTrayHostProbe } from './linux-tray-host.js';

type Reply = { error?: NodeJS.ErrnoException; stdout?: string };

function fakeExec(replies: Record<string, Reply>) {
	const calls: string[] = [];
	const exec = (
		file: string,
		_args: string[],
		_options: { timeout: number },
		callback: (error: Error | null, stdout: string) => void
	) => {
		calls.push(file);
		const reply = replies[file] ?? {
			error: Object.assign(new Error('missing'), { code: 'ENOENT' })
		};
		callback(reply.error ?? null, reply.stdout ?? '');
	};
	return { exec, calls };
}

describe('createLinuxTrayHostProbe', () => {
	it('reports a registered StatusNotifier host via gdbus', async () => {
		const { exec } = fakeExec({ gdbus: { stdout: '(<true>,)\n' } });
		const probe = createLinuxTrayHostProbe(exec);
		expect(await probe.refresh()).toBe(true);
		expect(probe.available).toBe(true);
	});

	it('falls back to dbus-send when gdbus is not installed', async () => {
		const { exec, calls } = fakeExec({
			'dbus-send': { stdout: 'method return\n   variant       boolean true\n' }
		});
		expect(await createLinuxTrayHostProbe(exec).refresh()).toBe(true);
		expect(calls).toEqual(['gdbus', 'dbus-send']);
	});

	it('reports no tray when the watcher is missing, has no host, or no CLI exists', async () => {
		const noWatcher = fakeExec({
			gdbus: { error: Object.assign(new Error('ServiceUnknown'), { code: 1 } as never) }
		});
		expect(await createLinuxTrayHostProbe(noWatcher.exec).refresh()).toBe(false);
		expect(
			await createLinuxTrayHostProbe(
				fakeExec({ gdbus: { stdout: '(<false>,)' } }).exec
			).refresh()
		).toBe(false);
		expect(await createLinuxTrayHostProbe(fakeExec({}).exec).refresh()).toBe(false);
	});
});
