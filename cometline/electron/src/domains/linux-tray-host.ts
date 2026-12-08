import { execFile } from 'node:child_process';

type ExecFile = (
	file: string,
	args: string[],
	options: { timeout: number },
	callback: (error: Error | null, stdout: string) => void
) => unknown;

const WATCHER = 'org.kde.StatusNotifierWatcher';
const PROPERTY = 'IsStatusNotifierHostRegistered';

// Same D-Bus property read through whichever CLI the distro ships.
const PROBES: Array<[string, string[]]> = [
	[
		'gdbus',
		[
			'call',
			'--session',
			'--dest',
			WATCHER,
			'--object-path',
			'/StatusNotifierWatcher',
			'--method',
			'org.freedesktop.DBus.Properties.Get',
			WATCHER,
			PROPERTY
		]
	],
	[
		'dbus-send',
		[
			'--session',
			'--print-reply',
			`--dest=${WATCHER}`,
			'/StatusNotifierWatcher',
			'org.freedesktop.DBus.Properties.Get',
			`string:${WATCHER}`,
			`string:${PROPERTY}`
		]
	]
];

/**
 * Whether a Linux desktop shows StatusNotifier tray icons (KDE, XFCE, waybar,
 * GNOME with the AppIndicator extension). Without a host, a Tray icon is
 * invisible, so the main window must not hide into it.
 */
export function createLinuxTrayHostProbe(exec: ExecFile = execFile as unknown as ExecFile) {
	let available = false;

	function run(index: number, resolve: (value: boolean) => void) {
		const probe = PROBES[index];
		if (!probe) {
			available = false;
			resolve(false);
			return;
		}
		exec(probe[0], probe[1], { timeout: 2000 }, (error, stdout) => {
			if ((error as NodeJS.ErrnoException | null)?.code === 'ENOENT') {
				run(index + 1, resolve);
				return;
			}
			available = !error && /\btrue\b/.test(String(stdout));
			resolve(available);
		});
	}

	return {
		refresh: () => new Promise<boolean>((resolve) => run(0, resolve)),
		get available() {
			return available;
		}
	};
}
