import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createMediaClipboard } from './media-clipboard.js';

const temporaryDirectories: string[] = [];

afterEach(() => {
	for (const directory of temporaryDirectories.splice(0)) {
		fs.rmSync(directory, { recursive: true, force: true });
	}
});

function fixture(platform: NodeJS.Platform = 'darwin', env: NodeJS.ProcessEnv = {}) {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cometline-media-clipboard-'));
	const home = path.join(root, "home with ' quote");
	const sessionDirectory = path.join(home, '.cometmind', 'media', 'session-1');
	fs.mkdirSync(sessionDirectory, { recursive: true });
	fs.writeFileSync(path.join(sessionDirectory, 'video-1.mp4'), 'video');
	temporaryDirectories.push(root);
	const run = vi.fn().mockResolvedValue(undefined);
	const runWithInput = vi.fn().mockResolvedValue(undefined);
	const clipboard = createMediaClipboard({
		fs,
		path,
		homedir: () => home,
		platform,
		env,
		run,
		runWithInput
	});
	return { clipboard, home, root, run, runWithInput };
}

describe('media clipboard', () => {
	it('copies a registered video path through an AppleScript argument', async () => {
		const { clipboard, home, run } = fixture();

		await expect(clipboard.copyMediaFile('session-1', 'video-1')).resolves.toEqual({
			ok: true
		});
		expect(run).toHaveBeenCalledWith('osascript', [
			'-e',
			'on run argv',
			'-e',
			'set the clipboard to POSIX file (item 1 of argv)',
			'-e',
			'end run',
			fs.realpathSync(path.join(home, '.cometmind', 'media', 'session-1', 'video-1.mp4'))
		]);
	});

	it('rejects traversal and arbitrary path input', async () => {
		const { clipboard, run } = fixture();

		await expect(clipboard.copyMediaFile('../outside', 'video-1')).resolves.toEqual({
			ok: false,
			error: 'Invalid media reference.'
		});
		await expect(clipboard.copyMediaFile('session-1', '../../outside')).resolves.toEqual({
			ok: false,
			error: 'Invalid media reference.'
		});
		expect(run).not.toHaveBeenCalled();
	});

	it('reports deleted or unknown videos without invoking AppleScript', async () => {
		const { clipboard, run } = fixture();

		await expect(clipboard.copyMediaFile('session-1', 'missing')).resolves.toEqual({
			ok: false,
			error: 'Video file was not found.'
		});
		expect(run).not.toHaveBeenCalled();
	});

	it('rejects media files reached through a session symlink outside the media root', async () => {
		const { clipboard, home, root, run } = fixture();
		const sessionDirectory = path.join(home, '.cometmind', 'media', 'session-1');
		const outsideDirectory = path.join(root, 'outside');
		fs.rmSync(sessionDirectory, { recursive: true });
		fs.mkdirSync(outsideDirectory);
		fs.writeFileSync(path.join(outsideDirectory, 'video-1.mp4'), 'video');
		fs.symlinkSync(outsideDirectory, sessionDirectory);

		await expect(clipboard.copyMediaFile('session-1', 'video-1')).resolves.toEqual({
			ok: false,
			error: 'Invalid media reference.'
		});
		expect(run).not.toHaveBeenCalled();
	});

	it('does not attempt native copy on unsupported platforms', async () => {
		const { clipboard, run } = fixture('win32');

		await expect(clipboard.copyMediaFile('session-1', 'video-1')).resolves.toEqual({
			ok: false,
			error: 'Copying video files is available on macOS and Linux only.'
		});
		expect(run).not.toHaveBeenCalled();
	});

	it('copies the video as a file URI with wl-copy on Wayland', async () => {
		const { clipboard, home, run, runWithInput } = fixture('linux', {
			WAYLAND_DISPLAY: 'wayland-1',
			DISPLAY: ':0'
		});
		const file = fs.realpathSync(
			path.join(home, '.cometmind', 'media', 'session-1', 'video-1.mp4')
		);

		await expect(clipboard.copyMediaFile('session-1', 'video-1')).resolves.toEqual({
			ok: true
		});
		expect(runWithInput).toHaveBeenCalledWith(
			'wl-copy',
			['--type', 'text/uri-list'],
			`${pathToFileURL(file).href}\r\n`
		);
		expect(run).not.toHaveBeenCalled();
	});

	it('copies the video as a file URI with xclip on X11', async () => {
		const { clipboard, runWithInput } = fixture('linux', { DISPLAY: ':0' });

		await expect(clipboard.copyMediaFile('session-1', 'video-1')).resolves.toEqual({
			ok: true
		});
		expect(runWithInput).toHaveBeenCalledWith(
			'xclip',
			['-selection', 'clipboard', '-t', 'text/uri-list'],
			expect.stringMatching(/^file:\/\/.*video-1\.mp4\r\n$/)
		);
	});

	it('names the missing Linux clipboard tool', async () => {
		const missing = Object.assign(new Error('spawn xclip ENOENT'), { code: 'ENOENT' });
		const x11 = fixture('linux', { DISPLAY: ':0' });
		x11.runWithInput.mockRejectedValue(missing);
		await expect(x11.clipboard.copyMediaFile('session-1', 'video-1')).resolves.toEqual({
			ok: false,
			error: 'Install xclip to copy videos on X11.'
		});

		const wayland = fixture('linux', { WAYLAND_DISPLAY: 'wayland-1' });
		wayland.runWithInput.mockRejectedValue(missing);
		await expect(wayland.clipboard.copyMediaFile('session-1', 'video-1')).resolves.toEqual({
			ok: false,
			error: 'Install wl-clipboard (wl-copy) to copy videos on Wayland.'
		});
	});

	it('refuses on Linux without a graphical session', async () => {
		const { clipboard, runWithInput } = fixture('linux', {});
		await expect(clipboard.copyMediaFile('session-1', 'video-1')).resolves.toEqual({
			ok: false,
			error: 'No graphical session found to copy the video to.'
		});
		expect(runWithInput).not.toHaveBeenCalled();
	});
});
