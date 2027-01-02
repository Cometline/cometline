import { describe, expect, it } from 'vitest';

import { saveStatusMessage } from './settings-save';

describe('saveStatusMessage', () => {
	it('reports reload distinctly from restart when no reload outcome is known', () => {
		expect(saveStatusMessage('app', 'reload')).toBe('Changes saved. CometMind reloaded.');
		expect(saveStatusMessage('app', 'restart')).toBe('Changes saved. CometMind restarted.');
		expect(saveStatusMessage('app', 'gateway')).toBe('Changes saved. Gateway restarted.');
		expect(saveStatusMessage('app', 'none')).toBe('Changes saved.');
		expect(saveStatusMessage('connector', 'reload')).toBe('Changes saved.');
	});

	it('reports a confirmed reload the same as before when reload succeeded', () => {
		const message = saveStatusMessage('app', 'reload', {
			action: 'reload',
			healthy: true
		});
		expect(message).toBe('Changes saved. CometMind reloaded.');
	});

	it('surfaces a restart fallback with the underlying error instead of pretending the reload worked', () => {
		const message = saveStatusMessage('app', 'reload', {
			action: 'restart-fallback',
			healthy: true,
			error: 'settings reload did not confirm within 35s'
		});
		expect(message).toBe(
			'Changes saved. CometMind reload failed and restarted instead (settings reload did not confirm within 35s).'
		);
	});

	it('surfaces an unhealthy restart fallback distinctly from a healthy one', () => {
		const message = saveStatusMessage('app', 'reload', {
			action: 'restart-fallback',
			healthy: false,
			error: 'boom'
		});
		expect(message).toBe(
			'Changes saved. CometMind reload failed and the restart did not come back up (boom). Check the CometMind log.'
		);
	});

	it('flags a reload/restart that did not come back healthy', () => {
		expect(saveStatusMessage('app', 'reload', { action: 'reload', healthy: false })).toBe(
			'Changes saved. CometMind reloaded but is not responding yet. Check the CometMind log.'
		);
		expect(saveStatusMessage('app', 'restart', { action: 'restart', healthy: false })).toBe(
			'Changes saved. CometMind restarted but is not responding yet. Check the CometMind log.'
		);
	});

	it('reports no runtime note when reload is explicitly null (no action requested)', () => {
		expect(saveStatusMessage('app', 'none', null)).toBe('Changes saved.');
	});
});
