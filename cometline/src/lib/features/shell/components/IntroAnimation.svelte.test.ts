// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { settingsStore } from '#lib/stores/settings.svelte.js';
import { shellStore } from '#lib/stores/shell.svelte.js';
import IntroAnimation from './IntroAnimation.svelte';

const matchMedia = window.matchMedia;

function reduceMotion() {
	window.matchMedia = ((query: string) => ({
		...matchMedia(query),
		matches: true
	})) as typeof window.matchMedia;
}

function advance(ms: number) {
	vi.advanceTimersByTime(ms);
	flushSync();
}

describe('IntroAnimation', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.spyOn(settingsStore, 'savePreferences').mockResolvedValue();
		shellStore.openIntro();
	});

	afterEach(() => {
		cleanup();
		document.body.innerHTML = '';
		window.matchMedia = matchMedia;
		shellStore.closeIntro();
		vi.restoreAllMocks();
		vi.useRealTimers();
	});

	it('plays the cast over the backdrop and closes when done', () => {
		const { container } = render(IntroAnimation);
		expect(container.querySelector('.backdrop img')).toHaveAttribute(
			'src',
			'/intro/visual-comet.jpg'
		);
		expect(container.querySelectorAll('.actor')).toHaveLength(3);
		advance(500);
		advance(4000);
		expect(shellStore.introOpen).toBe(true);
		advance(2500);
		expect(settingsStore.savePreferences).toHaveBeenCalledExactlyOnceWith({
			hasSeenIntro: true
		});
		advance(900);
		expect(shellStore.introOpen).toBe(false);
	});

	it.each(['Escape', 'Enter', ' '])('skips on %j', async (key) => {
		render(IntroAnimation);
		await fireEvent.keyDown(window, { key });
		await fireEvent.keyDown(window, { key });
		expect(settingsStore.savePreferences).toHaveBeenCalledExactlyOnceWith({
			hasSeenIntro: true
		});
		advance(900);
		expect(shellStore.introOpen).toBe(false);
	});

	it('skips on click', async () => {
		const { getByRole } = render(IntroAnimation);
		await fireEvent.click(getByRole('button', { name: 'Skip intro' }));
		advance(900);
		expect(shellStore.introOpen).toBe(false);
	});

	it('flies the lead onto the empty chat avatar', async () => {
		document.body.innerHTML = '<div class="empty-state"><div class="avatar"></div></div>';
		const target = document.querySelector('.avatar')!;
		vi.spyOn(target, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 80, 80));
		const { container } = render(IntroAnimation);
		advance(500);
		advance(2000);
		await fireEvent.keyDown(window, { key: 'Escape' });
		advance(790);
		const lead = container.querySelector<HTMLElement>('[data-role="lead"]')!;
		const [x, y] = lead.style.transform.match(/-?[\d.]+/g)!.map(Number);
		expect(x + 92).toBeCloseTo(140, 0);
		expect(y + 92).toBeCloseTo(140, 0);
		expect(target).not.toBeVisible();
		advance(50);
		expect(target).toBeVisible();
	});

	it('keeps each face spring running across frames and replays', () => {
		for (let run = 0; run < 2; run += 1) {
			const { container, unmount } = render(IntroAnimation);
			advance(500);
			for (let i = 0; i < 200; i += 1) advance(16);
			for (const body of container.querySelectorAll('g.body > g')) {
				const scale = body.getAttribute('transform')!.match(/scale\((\S+) (\S+)\)/)!;
				for (const value of scale.slice(1).map(Number)) {
					expect(value).toBeGreaterThan(0.6);
					expect(value).toBeLessThan(1.4);
				}
			}
			unmount();
		}
		// Hundreds of rendered frames can outlast the default limit on a busy machine.
	}, 30_000);

	it('holds a still title card with reduced motion', () => {
		reduceMotion();
		const { container } = render(IntroAnimation);
		expect(container.querySelector<HTMLElement>('.tagline')!.style.opacity).toBe('1');
		expect(container.querySelector('.face.animated')).toBeNull();
		advance(1700);
		expect(shellStore.introOpen).toBe(true);
		advance(200);
		expect(shellStore.introOpen).toBe(false);
	});
});
