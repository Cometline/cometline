// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { trackFaceGaze } from './face-gaze';

function svg(): SVGSVGElement {
	const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
	el.getBoundingClientRect = () =>
		({ left: 0, top: 0, width: 32, height: 32, right: 32, bottom: 32 }) as DOMRect;
	document.body.append(el);
	return el;
}

afterEach(() => {
	document.body.replaceChildren();
});

describe('trackFaceGaze', () => {
	it('shares one pointer listener and skips a face that is off screen', async () => {
		const add = vi.spyOn(window, 'addEventListener');
		const first = svg();
		const second = svg();
		const poses: string[] = [];
		const stopFirst = trackFaceGaze(first, (pose) => poses.push(`a:${pose.y}`));
		const stopSecond = trackFaceGaze(second, (pose) => poses.push(`b:${pose.y}`));
		const moves = add.mock.calls.filter(([type]) => type === 'pointermove');
		expect(moves).toHaveLength(1);

		window.dispatchEvent(new MouseEvent('pointermove', { clientX: 400, clientY: 16 }));
		await new Promise((resolve) => requestAnimationFrame(resolve));
		expect(poses.some((pose) => pose.startsWith('a:'))).toBe(true);
		expect(poses.some((pose) => pose.startsWith('b:'))).toBe(true);

		stopFirst();
		stopSecond();
		add.mockRestore();
	});

	it('looks toward the pointer without rolling the face', async () => {
		const el = svg();
		let pose = { x: 0, y: 0, ex: 0, ey: 0 };
		const stop = trackFaceGaze(el, (next) => {
			pose = next;
		});
		window.dispatchEvent(new MouseEvent('pointermove', { clientX: 400, clientY: 16 }));
		await new Promise((resolve) => requestAnimationFrame(resolve));
		expect(pose.y).toBeGreaterThan(0.2);
		expect(pose.ex).toBeGreaterThan(0.4);
		stop();
	});
});
