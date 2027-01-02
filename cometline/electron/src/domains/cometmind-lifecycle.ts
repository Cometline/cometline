import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Writable } from 'node:stream';
import type { RuntimeContext } from './runtime-context.js';

const COMETMIND_PORT = 7700;
const HEALTH_URL = `http://127.0.0.1:${COMETMIND_PORT}/api/v1/health`;
/** Descriptor the sidecar reads its client token from. */
const CLIENT_TOKEN_FD = 3;
/** Exit code of `cometmind serve` when another process holds the port. */
const EXIT_PORT_IN_USE = 98;
const PORT_RETRIES = 5;
const PORT_RETRY_MS = 500;
const MAX_RETRIES = 50;
const POLL_MS = 100;
const RESPAWN_BASE_MS = 500;
const RESPAWN_MAX_MS = 10_000;
const RESPAWN_MAX_ATTEMPTS = 10;
const LOG_MAX_BYTES = 10 * 1024 * 1024;
const LOG_BACKUP_COUNT = 1;
const LOG_ROTATE_CHECK_BYTES = 512 * 1024;
const PROCESS_STOP_GRACE_MS = 6000;
const PROCESS_STOP_FORCE_WAIT_MS = 2000;

export interface CometMindLifecycleDeps {
	context: RuntimeContext;
	resolveBinary(): string;
	environment(): NodeJS.ProcessEnv;
	getLogPath(): string;
	/** Tells CometMind that this launch created the desktop settings file. */
	createdDesktopSettings?(): boolean;
	/** Called when another process holds the port. The sidecar stays down until `start`. */
	onPortInUse?(): void;
	portRetryMs?: number;
}

export interface CometMindLifecycle {
	/** Authorizes this launch's windows to change runtime configuration. */
	readonly clientToken: string;
	installCliShim(): void;
	start(): void;
	stop(): Promise<void>;
	waitForHealth(): Promise<boolean>;
	/** Whether another process holds the port, so answers there are not ours. */
	portInUse(): boolean;
	terminateForExit(): void;
}

function rotateLogIfNeeded(logPath: string) {
	try {
		if (!fs.existsSync(logPath)) return;
		if (fs.statSync(logPath).size < LOG_MAX_BYTES) return;
		const oldest = `${logPath}.${LOG_BACKUP_COUNT}`;
		if (fs.existsSync(oldest)) fs.unlinkSync(oldest);
		fs.renameSync(logPath, oldest);
	} catch (error) {
		console.error(`Failed to rotate log ${logPath}:`, error);
	}
}

function createRotatingLogWriter(logPath: string) {
	rotateLogIfNeeded(logPath);
	let stream = fs.createWriteStream(logPath, { flags: 'a' });
	let bytesSinceCheck = 0;

	function maybeRotate() {
		try {
			if (!fs.existsSync(logPath) || fs.statSync(logPath).size < LOG_MAX_BYTES) return;
			stream.end();
			rotateLogIfNeeded(logPath);
			stream = fs.createWriteStream(logPath, { flags: 'a' });
			bytesSinceCheck = 0;
		} catch (error) {
			console.error(`Failed to rotate log ${logPath}:`, error);
		}
	}

	return {
		write(data: Buffer) {
			stream.write(data);
			bytesSinceCheck += data.length;
			if (bytesSinceCheck >= LOG_ROTATE_CHECK_BYTES) {
				bytesSinceCheck = 0;
				maybeRotate();
			}
		},
		end() {
			stream.end();
		}
	};
}

export function createCometMindLifecycle(deps: CometMindLifecycleDeps): CometMindLifecycle {
	// Kept in memory only, so agent shell commands cannot read it.
	const clientToken = randomBytes(32).toString('hex');
	let process: ChildProcess | null = null;
	let respawnTimer: NodeJS.Timeout | null = null;
	let respawnAttempts = 0;
	let portInUse = false;
	let portRetries = 0;

	function cliBinDirs() {
		const home = os.homedir();
		const dirs = [path.join(home, '.cometmind', 'bin'), path.join(home, '.local', 'bin')];
		if (globalThis.process.platform === 'darwin')
			dirs.push('/opt/homebrew/bin', '/usr/local/bin');
		return dirs;
	}

	function copyBinaryForAppImage(binary: string): string | null {
		if (globalThis.process.platform !== 'linux' || !globalThis.process.env.APPIMAGE)
			return null;
		const target = path.join(os.homedir(), '.cometmind', 'bin', 'cometmind');
		try {
			fs.mkdirSync(path.dirname(target), { recursive: true });
			const source = fs.statSync(binary);
			try {
				const current = fs.lstatSync(target);
				if (
					current.isFile() &&
					current.size === source.size &&
					Math.trunc(current.mtimeMs) === Math.trunc(source.mtimeMs)
				) {
					return target;
				}
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
			}
			const temp = `${target}.tmp-${globalThis.process.pid}`;
			fs.copyFileSync(binary, temp);
			fs.chmodSync(temp, 0o755);
			fs.utimesSync(temp, source.atime, source.mtime);
			fs.rmSync(target, { force: true });
			fs.renameSync(temp, target);
			return target;
		} catch (error) {
			console.warn('Unable to copy CometMind CLI out of the AppImage:', error);
			return null;
		}
	}

	function pathWithCliBins(envPath = '') {
		const entries = [
			...cliBinDirs(),
			...String(envPath || '')
				.split(path.delimiter)
				.filter(Boolean)
		];
		return [...new Set(entries)].join(path.delimiter);
	}

	function environment() {
		const env = deps.environment();
		return { ...env, PATH: pathWithCliBins(env.PATH) };
	}

	function isRunning() {
		return process !== null && process.exitCode === null;
	}

	function scheduleRespawn(reason: string) {
		if (deps.context.shouldSuppressSidecarRespawn() || respawnTimer) return;
		if (respawnAttempts >= RESPAWN_MAX_ATTEMPTS) {
			console.error(
				`CometMind respawn giving up after ${respawnAttempts} attempts (last: ${reason})`
			);
			return;
		}
		const delay = Math.min(RESPAWN_BASE_MS * 2 ** respawnAttempts, RESPAWN_MAX_MS);
		respawnAttempts += 1;
		console.warn(
			`CometMind died unexpectedly (${reason}); respawning in ${delay}ms (attempt ${respawnAttempts}/${RESPAWN_MAX_ATTEMPTS})`
		);
		respawnTimer = setTimeout(async () => {
			respawnTimer = null;
			if (deps.context.shouldSuppressSidecarRespawn() || isRunning()) return;
			start();
			if (await waitForHealth()) respawnAttempts = 0;
		}, delay);
	}

	function start() {
		if (isRunning()) return;
		if (respawnTimer) clearTimeout(respawnTimer);
		respawnTimer = null;
		portRetries = 0;
		launch();
	}

	/** A sidecar from an earlier launch may still be releasing the port. */
	function portTaken() {
		if (deps.context.shouldSuppressSidecarRespawn()) return;
		if (portRetries < PORT_RETRIES) {
			portRetries += 1;
			respawnTimer = setTimeout(() => {
				respawnTimer = null;
				if (!deps.context.shouldSuppressSidecarRespawn() && !isRunning()) launch();
			}, deps.portRetryMs ?? PORT_RETRY_MS);
			return;
		}
		portInUse = true;
		console.error(`Port ${COMETMIND_PORT} is held by another process`);
		deps.onPortInUse?.();
	}

	function launch() {
		portInUse = false;
		if (process && process.exitCode !== null) process = null;
		const binary = deps.resolveBinary();
		if (!fs.existsSync(binary)) {
			console.error(`CometMind binary not found: ${binary}`);
			return;
		}
		const logStream = createRotatingLogWriter(deps.getLogPath());
		const child = spawn(
			binary,
			[
				'serve',
				'--port',
				String(COMETMIND_PORT),
				'--watch-parent',
				'--client-token-fd',
				String(CLIENT_TOKEN_FD),
				...(deps.createdDesktopSettings?.() ? ['--created-desktop-settings'] : [])
			],
			{ stdio: ['ignore', 'pipe', 'pipe', 'pipe'], env: environment() }
		);
		process = child;
		const tokenPipe = child.stdio[CLIENT_TOKEN_FD] as Writable | null;
		// A sidecar that died early is reported by its exit handler.
		tokenPipe?.on('error', () => {});
		tokenPipe?.end(`${clientToken}\n`);
		child.stdout?.on('data', (data: Buffer) => logStream.write(data));
		child.stderr?.on('data', (data: Buffer) => logStream.write(data));
		child.on('exit', (code) => {
			console.log(`CometMind exited with code ${code}`);
			logStream.end();
			if (process === child) {
				process = null;
				if (code === EXIT_PORT_IN_USE) {
					portTaken();
					return;
				}
				portRetries = 0;
				scheduleRespawn(`exit code ${code}`);
			}
		});
		child.on('error', (error) => {
			console.error('CometMind spawn error:', error);
			logStream.end();
			if (process === child) {
				process = null;
				scheduleRespawn(`spawn error: ${error.message}`);
			}
		});
	}

	function stopProcess(proc: ChildProcess | null) {
		if (!proc) return Promise.resolve();
		return new Promise<void>((resolve) => {
			let settled = false;
			let forceTimer: NodeJS.Timeout | null = null;
			let hardTimer: NodeJS.Timeout | null = null;
			const finish = () => {
				if (settled) return;
				settled = true;
				if (forceTimer) clearTimeout(forceTimer);
				if (hardTimer) clearTimeout(hardTimer);
				resolve();
			};
			if (proc.exitCode !== null) return finish();
			proc.once('exit', finish);
			forceTimer = setTimeout(() => {
				try {
					proc.kill('SIGKILL');
				} catch {
					/* ignore */
				}
				hardTimer = setTimeout(finish, PROCESS_STOP_FORCE_WAIT_MS);
			}, PROCESS_STOP_GRACE_MS);
			try {
				proc.kill('SIGTERM');
			} catch {
				finish();
			}
		});
	}

	function stop() {
		if (respawnTimer) clearTimeout(respawnTimer);
		respawnTimer = null;
		respawnAttempts = 0;
		const current = process;
		process = null;
		return stopProcess(current);
	}

	async function waitForHealth() {
		for (let i = 0; i < MAX_RETRIES; i += 1) {
			if (portInUse) return false;
			try {
				if ((await fetch(HEALTH_URL, { signal: AbortSignal.timeout(1000) })).ok)
					return !portInUse;
			} catch {
				/* ignore */
			}
			await new Promise((resolve) => setTimeout(resolve, POLL_MS));
		}
		return false;
	}

	return {
		clientToken,
		installCliShim() {
			if (globalThis.process.platform === 'win32') return;
			let binary = deps.resolveBinary();
			if (!fs.existsSync(binary)) return;
			// An AppImage is mounted at a random /tmp/.mount_* path that vanishes
			// when the app exits, so a symlink into it would dangle. Copy the
			// binary to a stable location and point the shims at the copy.
			const appImageCopy = copyBinaryForAppImage(binary);
			if (appImageCopy) binary = appImageCopy;
			for (const dir of cliBinDirs()) {
				if (appImageCopy && path.join(dir, 'cometmind') === appImageCopy) continue;
				try {
					fs.mkdirSync(dir, { recursive: true });
					const shim = path.join(dir, 'cometmind');
					try {
						const stat = fs.lstatSync(shim);
						if (!stat.isSymbolicLink()) continue;
						if (fs.readlinkSync(shim) === binary) continue;
						fs.unlinkSync(shim);
					} catch (error) {
						if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
					}
					fs.symlinkSync(binary, shim);
				} catch (error) {
					console.warn(`Unable to install CometMind CLI shim in ${dir}:`, error);
				}
			}
		},
		start,
		stop,
		waitForHealth,
		portInUse: () => portInUse,
		terminateForExit() {
			try {
				process?.kill('SIGTERM');
			} catch {
				/* ignore */
			}
		}
	};
}
