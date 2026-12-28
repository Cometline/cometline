import { describe, expect, it, vi } from 'vitest';
import type { CustomPersona } from '../../../src/lib/types.js';

import {
	createPersonas,
	decodePersonaAvatarDataUrl,
	nextCustomPersonaId,
	normalizePersonaSlug,
	type PersonaDependencies
} from './personas.js';

describe('persona input validation', () => {
	it('normalizes custom IDs into traversal-safe slugs', () => {
		expect(normalizePersonaSlug(' ../My Persona/../../ ')).toBe('my-persona');
		expect(normalizePersonaSlug('...')).toBe('');
		expect(normalizePersonaSlug('a'.repeat(60))).toHaveLength(48);
	});

	it('accepts only PNG, JPEG, and WebP avatar data URLs', () => {
		expect(decodePersonaAvatarDataUrl('data:image/png;base64,YQ==')).toMatchObject({
			ext: '.png',
			buffer: Buffer.from('a')
		});
		expect(decodePersonaAvatarDataUrl('data:image/jpeg;base64,YQ==')).toMatchObject({
			ext: '.jpg'
		});
		expect(decodePersonaAvatarDataUrl('data:image/webp;base64,YQ==')).toMatchObject({
			ext: '.webp'
		});
		expect(decodePersonaAvatarDataUrl('data:image/jpg;base64,YQ==')).toBeNull();
		expect(decodePersonaAvatarDataUrl('data:image/gif;base64,YQ==')).toBeNull();
		expect(decodePersonaAvatarDataUrl('data:image/png;base64,not valid')).toBeNull();
	});

	it('rejects avatars larger than the 20 MB limit', () => {
		const payload = Buffer.alloc(20 * 1024 * 1024 + 1).toString('base64');
		expect(() => decodePersonaAvatarDataUrl(`data:image/png;base64,${payload}`)).toThrow(
			'Avatar image exceeds 20 MB limit'
		);
	});

	it('creates a stable, collision-free ID for an unnamed custom persona', () => {
		expect(nextCustomPersonaId('', 'My Persona', [{ id: 'my-persona' }], () => 1234)).toBe(
			'my-persona-2'
		);
		expect(nextCustomPersonaId('preferred', 'My Persona', [{ id: 'preferred' }])).toBe(
			'preferred'
		);
	});
});

const memoryPersonaPath = {
	dirname: (value: string) => value.slice(0, value.lastIndexOf('/')) || '/',
	extname: (value: string) => {
		const index = value.lastIndexOf('.');
		return index >= 0 ? value.slice(index) : '';
	},
	join: (...parts: string[]) => parts.join('/'),
	resolve: (...parts: string[]) => parts.join('/'),
	sep: '/' as const
};

function memoryPersonaFs(files: Map<string, string>, shipped: Map<string, string> = files) {
	const all = () => new Map([...shipped, ...files]);
	return {
		existsSync: (candidate: string) => all().has(candidate),
		mkdirSync: () => undefined,
		readFileSync: (candidate: string) => {
			const content = all().get(candidate);
			if (content === undefined) throw new Error('missing');
			return content;
		},
		statSync: () => ({ isFile: () => true, size: 1 }),
		writeFileSync: () => undefined,
		promises: {
			mkdir: async () => undefined,
			stat: async (candidate: string) => {
				if (!all().has(candidate)) throw new Error('missing');
				return { isFile: () => true, size: 1 };
			},
			readFile: async (candidate: string) => {
				const content = all().get(candidate);
				if (content === undefined) throw new Error('missing');
				return content;
			},
			writeFile: async (candidate: string, content: string) => {
				files.set(candidate, String(content).replace(/\n$/, ''));
			},
			rm: async () => undefined
		}
	} as unknown as PersonaDependencies['fs'];
}

describe('TestEditingBuiltinPersonaDoesNotChangeAnotherSpace', () => {
	it('saving Souma as Ren leaves Minako named Minako', async () => {
		const shipped = new Map<string, string>([
			['/runtime/../SOUL.md', 'minako shipped soul'],
			['/runtime/../SOUL_ORB.md', 'orb shipped soul'],
			['/runtime/../SOUL_MAN.md', 'souma shipped soul']
		]);
		const files = new Map<string, string>();
		let settings = {
			app: { personaId: 'minako', personas: { custom: [] as CustomPersona[] } }
		};
		const personas = createPersonas({
			fs: memoryPersonaFs(files, shipped),
			path: memoryPersonaPath,
			homedir: () => '/home',
			environment: {},
			platform: 'darwin',
			app: { getAppPath: () => '/app', isPackaged: false, dock: null } as never,
			resourcesPath: '/resources',
			nativeImage: { createFromPath: () => ({ isEmpty: () => true }) } as never,
			runtimeDirectory: '/runtime',
			getMainWindow: () => null,
			getMiniWindow: () => null,
			getTray: () => null,
			getSettings: () => settings as never,
			writeSettings: (next) => {
				settings = next as typeof settings;
				return next;
			},
			broadcastProviderSettingsChanged: () => undefined,
			broadcastPersonaAvatarChanged: () => undefined,
			now: () => 10
		});

		const saved = await personas.saveCustomPersona({
			id: 'souma',
			name: 'Ren',
			soulMarkdown: 'souma shipped soul'
		});
		expect(saved.ok).toBe(true);

		expect(personas.personaDisplayName('souma')).toBe('Ren');
		expect(personas.personaDisplayName('minako')).toBe('Minako');
		expect(personas.personaDisplayName('orb')).toBe('Orb');
		const orb = await personas.readPersonaSoul('orb');
		expect(orb.ok && orb.content).toBe('orb shipped soul');
		const minako = await personas.readPersonaSoul('minako');
		expect(minako.ok && minako.content).toBe('minako shipped soul');
		const souma = await personas.readPersonaSoul('souma');
		expect(souma.ok && souma.content).toBe('souma shipped soul');
	});
});

describe('TestResetBuiltinPersonaRestoresShippedSoul', () => {
	it('resetting Souma reads the shipped SOUL, not custom line', async () => {
		const shipped = new Map<string, string>([
			['/runtime/../SOUL.md', 'minako shipped soul'],
			['/runtime/../SOUL_ORB.md', 'orb shipped soul'],
			['/runtime/../SOUL_MAN.md', 'souma shipped soul']
		]);
		const files = new Map<string, string>();
		let settings = {
			app: { personaId: 'souma', personas: { custom: [] as CustomPersona[] } }
		};
		const personas = createPersonas({
			fs: memoryPersonaFs(files, shipped),
			path: memoryPersonaPath,
			homedir: () => '/home',
			environment: {},
			platform: 'darwin',
			app: { getAppPath: () => '/app', isPackaged: false, dock: null } as never,
			resourcesPath: '/resources',
			nativeImage: { createFromPath: () => ({ isEmpty: () => true }) } as never,
			runtimeDirectory: '/runtime',
			getMainWindow: () => null,
			getMiniWindow: () => null,
			getTray: () => null,
			getSettings: () => settings as never,
			writeSettings: (next) => {
				settings = next as typeof settings;
				return next;
			},
			broadcastProviderSettingsChanged: () => undefined,
			broadcastPersonaAvatarChanged: () => undefined,
			now: () => 10
		});

		await personas.saveCustomPersona({
			id: 'souma',
			name: 'Souma',
			soulMarkdown: 'custom line'
		});
		const edited = await personas.readPersonaSoul('souma');
		expect(edited.ok && edited.content).toBe('custom line');

		const reset = await personas.resetBuiltinPersona('souma');
		expect(reset.ok).toBe(true);
		const restored = await personas.readPersonaSoul('souma');
		expect(restored.ok && restored.content).toBe('souma shipped soul');
		expect(restored.ok && restored.content).not.toBe('custom line');
	});
});

describe('TestPersonaSaveDoesNotChangeProductIcon', () => {
	it('saving while Souma is in front still resolves Dock and tray to the product icon', async () => {
		const productIcon = { isEmpty: () => false };
		const dock = { setIcon: vi.fn() };
		const tray = { setImage: vi.fn() };
		const files = new Map<string, string>();
		let settings = {
			app: { personaId: 'souma', personas: { custom: [] as CustomPersona[] } }
		};
		const personas = createPersonas({
			fs: {
				...memoryPersonaFs(files),
				existsSync: (candidate: string) =>
					candidate.endsWith('/icon.png') ||
					candidate.endsWith('/trayIcon.png') ||
					files.has(candidate)
			} as never,
			path: memoryPersonaPath,
			homedir: () => '/home',
			environment: {},
			platform: 'darwin',
			app: {
				getAppPath: () => '/app',
				isPackaged: true,
				dock
			} as never,
			resourcesPath: '/resources',
			nativeImage: {
				createFromPath: vi.fn((candidate: string) =>
					candidate.endsWith('/icon.png') ? productIcon : { isEmpty: () => true }
				)
			} as never,
			runtimeDirectory: '/runtime',
			getMainWindow: () => null,
			getMiniWindow: () => null,
			getTray: () => tray as never,
			getSettings: () => settings as never,
			writeSettings: (next) => {
				settings = next as typeof settings;
				return next;
			},
			broadcastProviderSettingsChanged: () => undefined,
			broadcastPersonaAvatarChanged: () => undefined,
			now: () => 10
		});

		const saved = await personas.saveCustomPersona({
			id: 'souma',
			name: 'Ren',
			soulMarkdown: 'custom line',
			avatarDataUrl: 'data:image/png;base64,YQ=='
		});
		expect(saved.ok).toBe(true);
		expect(settings.app.personaId).toBe('souma');
		personas.applyProductIcon();
		expect(personas.getAppIconImage()).toBe(productIcon);
		expect(dock.setIcon).toHaveBeenCalledWith(productIcon);
		expect(tray.setImage).toHaveBeenCalledWith('/resources/trayIcon.png');
		expect(personas.resolveTrayResourcePath('trayIcon.png')).toBe('/resources/trayIcon.png');
	});
});

describe('deleteCustomPersona', () => {
	it('refuses orb without removing stored overrides', async () => {
		const files = new Map<string, string>();
		const orbOverride: CustomPersona = {
			id: 'orb',
			name: 'Orb',
			avatarPath: '',
			avatarToken: 'f:pebble:curious:cobalt',
			job: '',
			soulPath: '/home/.cometmind/personas/orb/SOUL.md',
			createdAt: 1
		};
		let settings = {
			app: { personaId: 'orb', personas: { custom: [orbOverride] } }
		};
		const rm = vi.fn();
		const baseFs = memoryPersonaFs(files);
		const personas = createPersonas({
			fs: { ...baseFs, promises: { ...baseFs.promises, rm } } as never,
			path: memoryPersonaPath,
			homedir: () => '/home',
			environment: {},
			platform: 'darwin',
			app: { getAppPath: () => '/app', isPackaged: false, dock: null } as never,
			resourcesPath: '/resources',
			nativeImage: { createFromPath: () => ({ isEmpty: () => true }) } as never,
			runtimeDirectory: '/runtime',
			getMainWindow: () => null,
			getMiniWindow: () => null,
			getTray: () => null,
			getSettings: () => settings as never,
			writeSettings: (next) => {
				settings = next as typeof settings;
				return next;
			},
			broadcastProviderSettingsChanged: () => undefined,
			broadcastPersonaAvatarChanged: () => undefined,
			now: () => 10
		});

		const result = await personas.deleteCustomPersona('orb');
		expect(result).toEqual({ ok: false, error: 'Orb cannot be deleted.' });
		expect(settings.app.personas.custom).toEqual([orbOverride]);
		expect(rm).not.toHaveBeenCalled();
	});

	it('deletes installed catalog personas such as minako', async () => {
		const files = new Map<string, string>();
		const minako: CustomPersona = {
			id: 'minako',
			name: 'Minako',
			avatarPath: '/home/.cometmind/personas/minako/avatar.png',
			avatarToken: '',
			job: '',
			soulPath: '/home/.cometmind/personas/minako/SOUL.md',
			createdAt: 1
		};
		let settings = {
			app: { personaId: 'minako', personas: { custom: [minako] } }
		};
		const rm = vi.fn();
		const baseFs = memoryPersonaFs(files);
		const personas = createPersonas({
			fs: { ...baseFs, promises: { ...baseFs.promises, rm } } as never,
			path: memoryPersonaPath,
			homedir: () => '/home',
			environment: {},
			platform: 'darwin',
			app: { getAppPath: () => '/app', isPackaged: false, dock: null } as never,
			resourcesPath: '/resources',
			nativeImage: { createFromPath: () => ({ isEmpty: () => true }) } as never,
			runtimeDirectory: '/runtime',
			getMainWindow: () => null,
			getMiniWindow: () => null,
			getTray: () => null,
			getSettings: () => settings as never,
			writeSettings: (next) => {
				settings = next as typeof settings;
				return next;
			},
			broadcastProviderSettingsChanged: () => undefined,
			broadcastPersonaAvatarChanged: () => undefined,
			now: () => 10
		});

		const result = await personas.deleteCustomPersona('minako');
		expect(result).toEqual({ ok: true });
		expect(settings.app.personas.custom).toEqual([]);
		expect(settings.app.personaId).toBe('orb');
		expect(rm).toHaveBeenCalled();
	});

	it('deletes non-built-in custom personas', async () => {
		const files = new Map<string, string>();
		const nova: CustomPersona = {
			id: 'nova',
			name: 'Nova',
			avatarPath: '/home/.cometmind/personas/nova/avatar.png',
			avatarToken: '',
			job: '',
			soulPath: '/home/.cometmind/personas/nova/SOUL.md',
			createdAt: 1
		};
		let settings = {
			app: { personaId: 'nova', personas: { custom: [nova] } }
		};
		const personas = createPersonas({
			fs: memoryPersonaFs(files),
			path: memoryPersonaPath,
			homedir: () => '/home',
			environment: {},
			platform: 'darwin',
			app: { getAppPath: () => '/app', isPackaged: false, dock: null } as never,
			resourcesPath: '/resources',
			nativeImage: { createFromPath: () => ({ isEmpty: () => true }) } as never,
			runtimeDirectory: '/runtime',
			getMainWindow: () => null,
			getMiniWindow: () => null,
			getTray: () => null,
			getSettings: () => settings as never,
			writeSettings: (next) => {
				settings = next as typeof settings;
				return next;
			},
			broadcastProviderSettingsChanged: () => undefined,
			broadcastPersonaAvatarChanged: () => undefined,
			now: () => 10
		});

		const result = await personas.deleteCustomPersona('nova');
		expect(result).toEqual({ ok: true });
		expect(settings.app.personas.custom).toEqual([]);
		expect(settings.app.personaId).toBe('orb');
	});
});

describe('custom persona avatar token', () => {
	function setup() {
		const files = new Map<string, string>();
		const settings = {
			app: { personaId: 'minako', personas: { custom: [] as CustomPersona[] } }
		};
		const stat = vi.fn();
		const fs = memoryPersonaFs(files);
		const broadcast = vi.fn();
		const personas = createPersonas({
			fs: { ...fs, promises: { ...fs.promises, stat } } as never,
			path: memoryPersonaPath,
			homedir: () => '/home',
			environment: {},
			platform: 'darwin',
			app: {
				getAppPath: () => '/app',
				isPackaged: true,
				dock: { setIcon: vi.fn() }
			} as never,
			resourcesPath: '/resources',
			nativeImage: { createFromPath: vi.fn() } as never,
			runtimeDirectory: '/runtime',
			getMainWindow: () => null,
			getMiniWindow: () => null,
			getTray: () => null,
			getSettings: () => settings as never,
			writeSettings: (next) => Object.assign(settings, next),
			broadcastProviderSettingsChanged: broadcast,
			broadcastPersonaAvatarChanged: vi.fn()
		});

		return { personas, settings, files, stat, broadcast };
	}

	it('rejects invalid avatars before writing SOUL or settings', async () => {
		const { personas, files, settings } = setup();
		for (const avatar of [
			{ avatarToken: 'f:orb:calm:fake' },
			{ avatarToken: 'f:missing:wink' },
			{ avatarToken: 'path/to/avatar' },
			{ avatarDataUrl: 'data:image/png;base64,=' },
			{ avatarDataUrl: 'data:image/gif;base64,YQ==' }
		]) {
			const result = await personas.saveCustomPersona({
				name: 'Blob',
				soulMarkdown: 'new',
				...avatar
			});
			expect(result.ok).toBe(false);
			expect(files.size).toBe(0);
			expect(settings.app.personas.custom).toHaveLength(0);
		}
	});

	it('stores f: as a token and does not read it as a file or switch persona', async () => {
		const { personas, settings, stat, broadcast } = setup();
		const saved = await personas.saveCustomPersona({
			name: 'Blob',
			soulMarkdown: 'hello',
			avatarToken: 'f:squircle:curious:berry'
		});
		expect(saved.ok).toBe(true);
		if (!saved.ok) return;
		expect(saved.persona.avatarToken).toBe('f:squircle:curious:berry');
		const legacy = await personas.saveCustomPersona({
			id: 'blob',
			name: 'Blob',
			soulMarkdown: 'hello',
			avatarToken: 'f:squircle:curio:berry'
		});
		expect(legacy.ok).toBe(true);
		if (legacy.ok) expect(legacy.persona.avatarToken).toBe('f:squircle:curious:berry');
		expect(settings.app.personaId).toBe('minako');
		expect(saved.persona.avatarPath).toBe('');
		expect(stat).not.toHaveBeenCalled();
		expect(broadcast).toHaveBeenCalled();

		const read = await personas.readPersonaAvatar(saved.persona.id);
		expect(read).toEqual({ ok: false, error: 'Avatar image not found' });
	});
});

describe('product icons stay persona-independent', () => {
	it('always applies the product Dock and tray icons', () => {
		const productIcon = { isEmpty: () => false };
		const trayIcon = { isEmpty: () => false };
		const dock = { setIcon: vi.fn() };
		const tray = { setImage: vi.fn() };
		const personas = createPersonas({
			fs: {
				existsSync: (candidate: string) =>
					candidate.endsWith('/icon.png') || candidate.endsWith('/trayIcon.png'),
				mkdirSync: vi.fn(),
				readFileSync: vi.fn(),
				statSync: vi.fn(),
				writeFileSync: vi.fn(),
				promises: {}
			} as never,
			path: {
				dirname: (value: string) => value,
				extname: (value: string) => {
					const index = value.lastIndexOf('.');
					return index >= 0 ? value.slice(index) : '';
				},
				join: (...parts: string[]) => parts.join('/'),
				resolve: (...parts: string[]) => parts.join('/'),
				sep: '/'
			},
			homedir: () => '/home',
			environment: {},
			platform: 'darwin',
			app: {
				getAppPath: () => '/app',
				isPackaged: true,
				dock
			} as never,
			resourcesPath: '/resources',
			nativeImage: {
				createFromPath: vi.fn((candidate: string) =>
					candidate.endsWith('/icon.png') ? productIcon : { isEmpty: () => true }
				)
			} as never,
			runtimeDirectory: '/runtime',
			getMainWindow: () => null,
			getMiniWindow: () => null,
			getTray: () => tray as never,
			getSettings: () => ({ app: { personaId: 'souma' } }) as never,
			writeSettings: vi.fn(),
			broadcastProviderSettingsChanged: vi.fn(),
			broadcastPersonaAvatarChanged: vi.fn()
		});

		expect(personas.getAppIconImage()).toBe(productIcon);
		expect(personas.resolveTrayResourcePath('trayIcon.png')).toBe('/resources/trayIcon.png');
		personas.applyProductIcon();
		expect(dock.setIcon).toHaveBeenCalledWith(productIcon);
		expect(tray.setImage).toHaveBeenCalledWith('/resources/trayIcon.png');
		expect(trayIcon.isEmpty()).toBe(false);
	});
});
