import { execFile, spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import type fs from 'node:fs';
import type path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const VIDEO_EXTENSIONS = new Set(['.mp4', '.webm']);

type FileSystem = Pick<typeof fs, 'promises'>;
type PathService = Pick<typeof path, 'extname' | 'join' | 'resolve' | 'sep'>;

export type CopyMediaFileResult = { ok: true } | { ok: false; error: string };

export interface MediaClipboardDependencies {
	fs: FileSystem;
	path: PathService;
	homedir(): string;
	platform: NodeJS.Platform;
	env?: NodeJS.ProcessEnv;
	run?: (command: string, args: string[]) => Promise<unknown>;
	/** Runs `command` with `input` on stdin (Linux clipboard tools). */
	runWithInput?: (command: string, args: string[], input: string) => Promise<unknown>;
}

function spawnWithInput(command: string, args: string[], input: string): Promise<void> {
	return new Promise((resolve, reject) => {
		// wl-copy and xclip fork to keep serving the selection; only wait for the
		// foreground process, not for the daemon's inherited stdout/stderr.
		const child = spawn(command, args, { stdio: ['pipe', 'ignore', 'ignore'] });
		child.once('error', reject);
		child.once('exit', (code) =>
			code === 0 ? resolve() : reject(new Error(`${command} exited with ${code}`))
		);
		child.stdin.end(input);
	});
}

/**
 * Linux clipboard tool for the current session. The copied value is the
 * file's URI as text/uri-list, the Linux equivalent of macOS's file
 * reference: file managers and chat apps paste it as the video file.
 */
function linuxClipboardCommand(env: NodeJS.ProcessEnv) {
	if (env.WAYLAND_DISPLAY) {
		return {
			command: 'wl-copy',
			args: ['--type', 'text/uri-list'],
			missing: 'Install wl-clipboard (wl-copy) to copy videos on Wayland.'
		};
	}
	if (env.DISPLAY) {
		return {
			command: 'xclip',
			args: ['-selection', 'clipboard', '-t', 'text/uri-list'],
			missing: 'Install xclip to copy videos on X11.'
		};
	}
	return null;
}

function safeSegment(value: unknown): string | null {
	const segment = typeof value === 'string' ? value.trim() : '';
	if (!segment || segment.includes('..') || /[/\\\0]/.test(segment)) return null;
	return segment;
}

function withinRoot(root: string, target: string, pathService: PathService): boolean {
	return target === root || target.startsWith(`${root}${pathService.sep}`);
}

export function createMediaClipboard(dependencies: MediaClipboardDependencies) {
	const run = dependencies.run ?? execFileAsync;
	const runWithInput = dependencies.runWithInput ?? spawnWithInput;
	const env = dependencies.env ?? process.env;

	async function copyMediaFile(
		sessionIdInput: unknown,
		mediaIdInput: unknown
	): Promise<CopyMediaFileResult> {
		const linuxClipboard =
			dependencies.platform === 'linux' ? linuxClipboardCommand(env) : null;
		if (dependencies.platform !== 'darwin' && !linuxClipboard) {
			return {
				ok: false,
				error:
					dependencies.platform === 'linux'
						? 'No graphical session found to copy the video to.'
						: 'Copying video files is available on macOS and Linux only.'
			};
		}

		const sessionId = safeSegment(sessionIdInput);
		const mediaId = safeSegment(mediaIdInput);
		if (!sessionId || !mediaId) return { ok: false, error: 'Invalid media reference.' };

		try {
			const mediaRoot = await dependencies.fs.promises.realpath(
				dependencies.path.resolve(dependencies.homedir(), '.cometmind', 'media')
			);
			const sessionDirectory = dependencies.path.resolve(mediaRoot, sessionId);
			if (!withinRoot(mediaRoot, sessionDirectory, dependencies.path)) {
				return { ok: false, error: 'Invalid media reference.' };
			}

			const entries = await dependencies.fs.promises.readdir(sessionDirectory, {
				withFileTypes: true
			});
			const entry = entries.find((candidate) => {
				if (!candidate.isFile()) return false;
				const extension = dependencies.path.extname(candidate.name).toLowerCase();
				return (
					VIDEO_EXTENSIONS.has(extension) && candidate.name === `${mediaId}${extension}`
				);
			});
			if (!entry) return { ok: false, error: 'Video file was not found.' };

			const filePath = await dependencies.fs.promises.realpath(
				dependencies.path.join(sessionDirectory, entry.name)
			);
			if (!withinRoot(mediaRoot, filePath, dependencies.path)) {
				return { ok: false, error: 'Invalid media reference.' };
			}

			if (linuxClipboard) {
				try {
					await runWithInput(
						linuxClipboard.command,
						linuxClipboard.args,
						`${pathToFileURL(filePath).href}\r\n`
					);
				} catch (error) {
					if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
						return { ok: false, error: linuxClipboard.missing };
					}
					throw error;
				}
				return { ok: true };
			}
			await run('osascript', [
				'-e',
				'on run argv',
				'-e',
				'set the clipboard to POSIX file (item 1 of argv)',
				'-e',
				'end run',
				filePath
			]);
			return { ok: true };
		} catch (error) {
			if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
				return { ok: false, error: 'Video file was not found.' };
			}
			return { ok: false, error: 'Could not copy this video.' };
		}
	}

	return { copyMediaFile };
}
