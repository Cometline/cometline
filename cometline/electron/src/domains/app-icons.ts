import fs from 'node:fs';
import path from 'node:path';
import type { App, BrowserWindow, Tray } from 'electron';

type NativeImageService = Pick<typeof import('electron').nativeImage, 'createFromPath'>;

/** Dock, window and tray icons. They stay on the product icon for every persona. */
export function createAppIcons(dependencies: {
	platform: NodeJS.Platform;
	app: Pick<App, 'getAppPath' | 'isPackaged' | 'dock'>;
	resourcesPath: string;
	nativeImage: NativeImageService;
	runtimeDirectory: string;
	getMainWindow: () => BrowserWindow | null;
	getMiniWindow: () => BrowserWindow | null;
	getTray: () => Tray | null;
}) {
	const { app, nativeImage } = dependencies;

	function resolveTrayResourcePath(filename: string) {
		if (app.isPackaged) return path.join(dependencies.resourcesPath, filename);
		return path.join(app.getAppPath(), 'buildResources', filename);
	}

	function loadMacOSTrayImage(baseFilename: string, { template = false } = {}) {
		const imagePath = resolveTrayResourcePath(baseFilename);
		if (!fs.existsSync(imagePath)) return null;
		const image = nativeImage.createFromPath(imagePath);
		if (image.isEmpty()) return null;
		const size = image.getSize();
		const scaleFactors = image.getScaleFactors();
		if (scaleFactors.length === 1 && scaleFactors[0] === 1 && size.width > 18) {
			const resized = image.resize({ width: 16, height: 16, quality: 'best' });
			if (resized.isEmpty()) return null;
			if (template) resized.setTemplateImage(true);
			return resized;
		}
		if (template) image.setTemplateImage(true);
		return image;
	}

	function resolveTrayIconCandidates() {
		if (dependencies.platform === 'darwin') {
			return ['trayIcon.png', 'trayTemplate.png'];
		}
		return ['trayIcon.png', 'icon.png'];
	}

	function resolveTrayIcon() {
		const candidates = resolveTrayIconCandidates();
		for (const filename of candidates) {
			const resourcePath = resolveTrayResourcePath(filename);
			if (!fs.existsSync(resourcePath)) continue;
			if (dependencies.platform === 'darwin') {
				const isTemplateAsset = filename === 'trayTemplate.png';
				const image = loadMacOSTrayImage(filename, { template: isTemplateAsset });
				if (image) {
					if (!app.isPackaged) {
						console.log(
							'[tray] Using',
							resourcePath,
							image.getSize(),
							image.getScaleFactors()
						);
					}
					return image;
				}
				continue;
			}
			const source = nativeImage.createFromPath(resourcePath);
			if (source.isEmpty()) continue;
			return source.resize({ width: 18, height: 18, quality: 'best' });
		}
		const checked = candidates.map((name) => resolveTrayResourcePath(name));
		console.warn('[tray] No tray icon found; checked:', checked.join(', '));
		return null;
	}

	function resolveAppIconPaths() {
		if (app.isPackaged) return [path.join(dependencies.resourcesPath, 'icon.png')];
		return [
			path.join(app.getAppPath(), 'static', 'app_icon.png'),
			path.join(dependencies.runtimeDirectory, '..', 'static', 'app_icon.png'),
			path.join(app.getAppPath(), 'buildResources', 'icon.png'),
			path.join(dependencies.runtimeDirectory, '..', 'buildResources', 'icon.png')
		];
	}

	function getAppIconPath() {
		return resolveAppIconPaths().find((candidate) => fs.existsSync(candidate));
	}

	function getAppIconImage() {
		const iconPath = getAppIconPath();
		if (!iconPath) return null;
		const image = nativeImage.createFromPath(iconPath);
		return image.isEmpty() ? null : image;
	}

	function resolveTrayImageSource() {
		const trayIconPath = resolveTrayResourcePath('trayIcon.png');
		if (fs.existsSync(trayIconPath)) return trayIconPath;
		return resolveTrayIcon();
	}

	function applyProductIcon() {
		const image = getAppIconImage();
		if (!image) {
			console.warn('[icon] No product app icon found');
			return;
		}
		if (dependencies.platform === 'darwin') app.dock?.setIcon(image);
		const mainWindow = dependencies.getMainWindow();
		if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setIcon(image);
		const miniWindow = dependencies.getMiniWindow();
		if (miniWindow && !miniWindow.isDestroyed()) miniWindow.setIcon(image);
		const tray = dependencies.getTray();
		if (!tray) return;
		const trayImageSource = resolveTrayImageSource();
		if (typeof trayImageSource === 'string') {
			tray.setImage(trayImageSource);
			return;
		}
		if (trayImageSource) tray.setImage(trayImageSource);
	}

	return { applyProductIcon, getAppIconImage, resolveTrayIcon, resolveTrayResourcePath };
}
