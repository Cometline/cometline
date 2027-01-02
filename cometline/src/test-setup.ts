import '@testing-library/jest-dom/vitest';
import net from 'node:net';
import { vi } from 'vitest';

// Keep tests away from a CometMind running on the developer's machine.
// Port 1 refuses the connection, as if no backend were running.
const connect = net.Socket.prototype.connect as (...args: unknown[]) => net.Socket;
net.Socket.prototype.connect = function (this: net.Socket, ...args: unknown[]) {
	const target = Array.isArray(args[0]) ? args[0][0] : args[0];
	if (target && typeof target === 'object') {
		if (Number(target.port) === 7700) target.port = 1;
	} else if (Number(target) === 7700) {
		args[0] = 1;
	}
	return connect.apply(this, args);
} as typeof net.Socket.prototype.connect;

if (typeof window !== 'undefined') {
	Object.defineProperty(window, 'matchMedia', {
		writable: true,
		value: vi.fn().mockImplementation((query: string) => ({
			matches: false,
			media: query,
			onchange: null,
			addListener: vi.fn(),
			removeListener: vi.fn(),
			addEventListener: vi.fn(),
			removeEventListener: vi.fn(),
			dispatchEvent: vi.fn()
		}))
	});

	if (!HTMLElement.prototype.animate) {
		HTMLElement.prototype.animate = vi.fn().mockReturnValue({
			finished: Promise.resolve(),
			cancel: vi.fn(),
			play: vi.fn(),
			pause: vi.fn()
		});
	}

	if (!Element.prototype.getAnimations) {
		Element.prototype.getAnimations = () => [];
	}
}
