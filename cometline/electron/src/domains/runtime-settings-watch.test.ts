import { describe, expect, it, vi } from 'vitest';
import { watchSettingsFile } from './runtime.js';

describe('desktop settings watch', () => {
	it('broadcasts the settings read after the file changes', () => {
		let emit = () => {};
		const read = vi.fn(() => ({ app: { personaId: 'orb' } }));
		const broadcast = vi.fn();
		watchSettingsFile(
			{
				watch: (_path, listener) => {
					emit = listener as () => void;
					return { close: vi.fn() } as never;
				}
			},
			'/home/.cometmind/cometline-desktop.json',
			read as never,
			broadcast as never
		);
		emit();
		expect(read).toHaveBeenCalled();
		expect(broadcast).toHaveBeenCalledWith({ app: { personaId: 'orb' } });
	});
});
