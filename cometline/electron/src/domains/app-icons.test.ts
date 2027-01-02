import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';

import { createAppIcons } from './app-icons.js';

let resourcesPath = '';
afterEach(() => fs.rmSync(resourcesPath, { recursive: true, force: true }));

it('applies the product Dock and tray icons', () => {
	resourcesPath = fs.mkdtempSync(path.join(os.tmpdir(), 'cometline-icons-'));
	fs.writeFileSync(path.join(resourcesPath, 'icon.png'), '');
	fs.writeFileSync(path.join(resourcesPath, 'trayIcon.png'), '');
	const productIcon = { isEmpty: () => false };
	const dock = { setIcon: vi.fn() };
	const tray = { setImage: vi.fn() };
	const icons = createAppIcons({
		platform: 'darwin',
		app: { getAppPath: () => '/app', isPackaged: true, dock } as never,
		resourcesPath,
		nativeImage: {
			createFromPath: (candidate: string) =>
				candidate.endsWith('/icon.png') ? productIcon : { isEmpty: () => true }
		} as never,
		runtimeDirectory: '/runtime',
		getMainWindow: () => null,
		getMiniWindow: () => null,
		getTray: () => tray as never
	});

	expect(icons.getAppIconImage()).toBe(productIcon);
	expect(icons.resolveTrayResourcePath('trayIcon.png')).toBe(
		path.join(resourcesPath, 'trayIcon.png')
	);
	icons.applyProductIcon();
	expect(dock.setIcon).toHaveBeenCalledWith(productIcon);
	expect(tray.setImage).toHaveBeenCalledWith(path.join(resourcesPath, 'trayIcon.png'));
});
