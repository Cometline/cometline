// @vitest-environment jsdom
import { render } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { personaAvatarToken, resolvePersona } from './index';
import { personaAvatarCache } from './avatar-cache.svelte';
import { faceColor } from './face-token';
import PersonaMark from './PersonaMark.svelte';

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('persona marks', () => {
	it.each(['circle', 'minako', 'souma'])(
		'holds the wrench only during link on %s',
		async (shape) => {
			const props = { avatarSrc: '', avatarToken: `f:${shape}:cobalt`, active: true };
			const { container, rerender } = render(PersonaMark, {
				props: { ...props, expression: 'link' }
			});
			expect(container.querySelector('.marks .wrench')).toHaveAttribute('stroke', 'none');
			expect(container.querySelectorAll('.marks .wrench path')).toHaveLength(2);
			expect(container.querySelectorAll('.eye')).toHaveLength(2);
			await rerender({ ...props, expression: 'keen' });
			expect(container.querySelector('.wrench')).toBeNull();
		}
	);
	it.each(['berry', 'sand', 'cobalt'])('tints both the wrench and grip with %s', (color) => {
		const { container } = render(PersonaMark, {
			props: { avatarSrc: '', avatarToken: `f:circle:${color}`, expression: 'link' }
		});
		const [tool, grip] = container.querySelectorAll('.wrench path');
		expect(tool?.getAttribute('fill')).toContain(faceColor(color).fill);
		expect(grip).toHaveAttribute('fill', faceColor(color).fill);
	});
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
		expect(personaAvatarCache.avatarSrcFor(nameOnly)).toBe('');
		expect(readPersonaAvatar).not.toHaveBeenCalled();
	});

	it('uses a face only when no uploaded image is set', async () => {
		const person = {
			id: 'reader',
			name: 'Reader',
			avatarToken: '',
			avatarPath: '',
			soulPath: 'SOUL.md',
			createdAt: 1
		};
		expect(personaAvatarToken(resolvePersona(person.id, [person]))).toMatch(/^f:.*:cobalt$/);
		const uploaded = resolvePersona(person.id, [{ ...person, avatarPath: 'avatar.png' }]);
		const dataUrl = 'data:image/png;base64,YQ==';
		vi.stubGlobal('electronAPI', {
			readPersonaAvatar: vi.fn().mockResolvedValue({ ok: true, dataUrl })
		});
		expect(personaAvatarToken(uploaded)).toBe('');
		await personaAvatarCache.ensureCustomAvatar(person.id);
		expect(personaAvatarCache.avatarSrcFor(uploaded)).toBe(dataUrl);
		personaAvatarCache.invalidate(person.id);
	});
	it('orbits only the outer marks, not the clipped texture, during swirl', () => {
		const { container } = render(PersonaMark, {
			props: {
				avatarSrc: '',
				avatarToken: 'f:circle:cobalt',
				active: true,
				expression: 'swirl'
			}
		});
		const texture = container.querySelector('.body [clip-path]');
		expect(texture?.querySelectorAll('path')).toHaveLength(2);
		expect(texture?.querySelector('[transform]')).toBeNull();
		expect(container.querySelectorAll('.marks [transform^="rotate"] path')).toHaveLength(3);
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

	it('turns the body toward the pointer without moving the eye anchor', async () => {
		const { container, rerender } = render(PersonaMark, {
			props: { avatarSrc: '', avatarToken: 'f:circle:curious', animated: true, follow: true }
		});
		const anchor = container.querySelector('g[transform*="translate(16 16)"]');
		const turn = container.querySelector('.turn');
		const before = turn?.getAttribute('style');
		window.dispatchEvent(new MouseEvent('pointermove', { clientX: 500, clientY: 100 }));
		await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
		expect(turn?.getAttribute('style')).toMatch(/rotateX\(.*rotateY\(/);
		expect(turn?.getAttribute('style')).not.toMatch(/rotateZ/);
		expect(turn?.getAttribute('style')).not.toBe(before);
		expect(anchor?.getAttribute('transform')).toContain('translate(16 16)');
		expect(container.querySelector('.gaze')?.getAttribute('style')).toMatch(/translate\(/);
		await rerender({ animated: false });
		const still = turn?.getAttribute('style');
		window.dispatchEvent(new MouseEvent('pointermove', { clientX: 10, clientY: 900 }));
		expect(turn?.getAttribute('style')).toBe(still);
	});

	it('keeps the running pose when the face is unmounted and mounted again', async () => {
		const frames: FrameRequestCallback[] = [];
		let now = 0;
		vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
			frames.push(callback);
			return frames.length;
		});
		vi.stubGlobal('cancelAnimationFrame', (id: number) => {
			delete frames[id - 1];
		});
		async function paint(ms: number) {
			now += ms;
			const due = frames.splice(0);
			for (const frame of due) frame(now);
			await Promise.resolve();
		}

		const props = {
			avatarSrc: '',
			avatarToken: 'f:circle:curious',
			seed: 'orb:sess-running',
			animated: true,
			active: true,
			expression: 'thinking' as const
		};
		const rest = render(PersonaMark, {
			props: { ...props, animated: false, active: false, expression: 'curious' }
		});
		const bodyOf = (root: HTMLElement) => root.querySelector('g.body path')?.getAttribute('d');
		const resting = bodyOf(rest.container);
		rest.unmount();

		const first = render(PersonaMark, { props });
		const mounted = bodyOf(first.container);
		await paint(16);
		await paint(400);
		const parked = bodyOf(first.container);
		expect(parked).toBeTruthy();
		expect(parked).not.toBe(resting);
		expect(parked).not.toBe(mounted);
		first.unmount();

		const again = render(PersonaMark, { props });
		expect(bodyOf(again.container)).toBe(parked);
	});

	it('does not turn when follow is off', async () => {
		const { container } = render(PersonaMark, {
			props: { avatarSrc: '', avatarToken: 'f:circle:curious', animated: true, follow: false }
		});
		const turn = container.querySelector('.turn');
		const before = turn?.getAttribute('style');
		window.dispatchEvent(new MouseEvent('pointermove', { clientX: 500, clientY: 100 }));
		await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
		expect(turn?.getAttribute('style')).toBe(before);
	});
});
