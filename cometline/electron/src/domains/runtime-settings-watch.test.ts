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
	it('keeps the last valid settings when an external edit is invalid', () => {
		const report = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			let emit = () => {};
			const broadcast = vi.fn();
			watchSettingsFile(
				{
					watch: (_path, listener) => {
						emit = listener as () => void;
						return { close: vi.fn() } as never;
					}
				},
				'test-settings.json',
				() => {
					throw new Error('private detail');
				},
				broadcast
			);
			emit();
			expect(broadcast).not.toHaveBeenCalled();
			expect(report).toHaveBeenCalledWith(
				'Could not reload desktop settings; check settings.'
			);
		} finally {
			report.mockRestore();
		}
	});
});
