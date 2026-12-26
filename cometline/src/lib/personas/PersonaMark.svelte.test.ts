// @vitest-environment jsdom
import { render } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolvePersona } from './index';
import { personaAvatarCache } from './avatar-cache.svelte';
import { faceColor } from './face-token';
import PersonaMark from './PersonaMark.svelte';

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('persona marks', () => {
	it('uses the override name and token without trying to read a file', () => {
		const readPersonaAvatar = vi.fn();
		vi.stubGlobal('electronAPI', { readPersonaAvatar });
		const ren = {
			id: 'souma',
			name: 'Ren',
			avatarToken: '🌙',
			avatarPath: '',
			soulPath: 'SOUL.md',
			createdAt: 1
		};
		const resolved = resolvePersona('souma', [ren]);
		expect(resolved).toMatchObject({
			kind: 'custom',
			label: 'Ren',
			persona: { avatarToken: '🌙' }
		});
		personaAvatarCache.avatarSrcFor(resolved);
		const nameOnly = resolvePersona('souma', [{ ...ren, avatarToken: '' }]);
		expect(nameOnly.label).toBe('Ren');
		expect(personaAvatarCache.avatarSrcFor(nameOnly)).toBe('/project_avatar_man_192.png');
		expect(readPersonaAvatar).not.toHaveBeenCalled();
	});

	it('keeps static faces centered, painted in the selected palette and timer-free', () => {
		vi.useFakeTimers();
		const { container } = render(PersonaMark, {
			props: { avatarSrc: '', avatarToken: 'f:droplet:curious:berry' }
		});
		expect(container.querySelector('path')).toHaveAttribute('fill', faceColor('berry').fill);
		const anchor = container.querySelector('g[transform*="translate(16 19.1)"]');
		expect(anchor).toBeTruthy();
		expect(anchor?.getAttribute('style')).toBeFalsy();
		expect(vi.getTimerCount()).toBe(0);
	});

	it('paints the live expression instead of the stored token expression', () => {
		const stored = render(PersonaMark, {
			props: { avatarSrc: '', avatarToken: 'f:circle:wink' }
		});
		expect(stored.container.querySelector('.eyes.wink')).toBeTruthy();
		const live = render(PersonaMark, {
			props: { avatarSrc: '', avatarToken: 'f:circle:curious', expression: 'wink' }
		});
		expect(live.container.querySelector('.eyes.wink')).toBeTruthy();
		expect(live.container.querySelectorAll('.eye')).toHaveLength(2);
	});

	it('tracks the pointer outside the preview without displacing the eye anchor', async () => {
		const { container, rerender } = render(PersonaMark, {
			props: { avatarSrc: '', avatarToken: 'f:circle:curious', animated: true, follow: true }
		});
		const anchor = container.querySelector('g[transform*="translate(16 16)"]');
		const before = anchor?.outerHTML;
		window.dispatchEvent(new MouseEvent('pointermove', { clientX: 500, clientY: 100 }));
		expect(anchor?.outerHTML).not.toBe(before);
		expect(anchor?.getAttribute('style')).toBeFalsy();
		await rerender({ animated: false });
		const still = anchor?.outerHTML;
		window.dispatchEvent(new MouseEvent('pointermove', { clientX: 10, clientY: 900 }));
		expect(anchor?.outerHTML).toBe(still);
	});
});
