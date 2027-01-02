// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { artifactBridge } from './artifact-bridge';
import { artifactDocument } from './artifact-document';

const root = document.documentElement;
let sent: Record<string, unknown>[];
let cleanup: () => void;

function box(element: Element, height: number, top = 0) {
	element.getBoundingClientRect = () =>
		({ top, bottom: top + height, height, left: 0, right: 600, width: 600 }) as DOMRect;
}

function start(html: string) {
	document.body.innerHTML = html;
	artifactBridge({ stage: 400, minStage: 280, max: 640 });
}

function loaded() {
	window.dispatchEvent(new Event('DOMContentLoaded'));
}

function layout(data: Record<string, unknown>, source: MessageEventSource | null = window) {
	window.dispatchEvent(
		new MessageEvent('message', { source, data: { type: 'artifact-layout', ...data } })
	);
}

beforeEach(() => {
	sent = [];
	const listeners: Parameters<typeof window.removeEventListener>[] = [];
	const observers: MutationObserver[] = [];
	const add = window.addEventListener.bind(window);
	vi.spyOn(window, 'addEventListener').mockImplementation((type, listener, options) => {
		listeners.push([type, listener, options]);
		add(type, listener, options);
	});
	vi.spyOn(window, 'postMessage').mockImplementation((message: unknown) => {
		sent.push(message as Record<string, unknown>);
	});
	const Native = MutationObserver;
	vi.stubGlobal(
		'MutationObserver',
		class extends Native {
			constructor(callback: MutationCallback) {
				super(callback);
				observers.push(this);
			}
		}
	);
	vi.stubGlobal(
		'ResizeObserver',
		class {
			observe() {}
		}
	);
	vi.stubGlobal('innerWidth', 600);
	vi.stubGlobal('innerHeight', 240);
	Object.defineProperty(root, 'clientWidth', { configurable: true, value: 600 });
	Object.defineProperty(root, 'clientHeight', { configurable: true, value: 240 });
	cleanup = () => {
		for (const args of listeners) window.removeEventListener(...args);
		for (const observer of observers) observer.disconnect();
	};
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	root.removeAttribute('style');
	document.body.removeAttribute('style');
	document.body.innerHTML = '';
});

it('keeps the content policy ahead of generated markup', () => {
	const html = '<p>generated</p>';
	const doc = artifactDocument(html);
	const head = doc.slice(0, doc.indexOf(html));
	for (const rule of [
		"default-src 'none'",
		"connect-src 'none'",
		"frame-src 'none'",
		"form-action 'none'",
		"base-uri 'none'"
	]) {
		expect(head).toContain(rule);
	}
	expect(head.indexOf('Content-Security-Policy')).toBeLessThan(head.indexOf('<script>'));
	const script = head.slice(head.indexOf('<script>') + 8, head.indexOf('</script>'));
	expect(() => new Function(script)).not.toThrow();
	expect(doc.endsWith(`<body>${html}</body></html>`)).toBe(true);
});

it('reports content height including body margins', () => {
	start('<p>Hello</p>');
	document.body.style.margin = '20px';
	box(document.body, 150, 20);
	loaded();
	expect(sent).toEqual([
		expect.objectContaining({ type: 'artifact-size', height: 190, viewport: 240, width: 600 })
	]);
	window.dispatchEvent(new Event('resize'));
	expect(sent).toHaveLength(1);
});

it('measures content that overflows the body', () => {
	start('<div>Tall</div>');
	box(document.body, 100);
	Object.defineProperty(document.body, 'clientHeight', { configurable: true, value: 100 });
	Object.defineProperty(document.body, 'scrollHeight', { configurable: true, value: 420 });
	loaded();
	expect(sent[0].height).toBe(420);
	Reflect.deleteProperty(document.body, 'clientHeight');
	Reflect.deleteProperty(document.body, 'scrollHeight');
});

it('gives full-window fixed layouts the stage height', () => {
	start('<div style="position: fixed">App</div>');
	box(document.body, 0);
	box(document.body.firstElementChild!, 240);
	loaded();
	expect(sent[0].height).toBe(400);
});

it('stays quiet while the frame is hidden', () => {
	start('<p>Hello</p>');
	box(document.body, 150);
	vi.stubGlobal('innerWidth', 0);
	loaded();
	expect(sent).toEqual([]);
});

it('pins viewport units inline and releases them when expanded', () => {
	start('<style>.hero { min-height: 100vh; }</style><div style="height: 50dvh"></div>');
	box(document.body, 400);
	loaded();
	const sheet = document.querySelector('style')!.sheet!;
	expect((sheet.cssRules[0] as CSSStyleRule).style.cssText).toContain('--cometline-vh');
	expect(document.querySelector('div')!.style.cssText).toContain('--cometline-vh');
	expect(root.style.getPropertyValue('--cometline-vh')).toBe('4px');

	layout({ expanded: true }, null);
	expect(root.style.getPropertyValue('--cometline-vh')).toBe('4px');

	layout({ expanded: true });
	expect(root.style.getPropertyValue('--cometline-vh')).toBe('1vh');
	box(document.body, 700);
	window.dispatchEvent(new Event('resize'));
	expect(sent).toHaveLength(1);

	layout({ expanded: false, limit: 320 });
	expect(root.style.getPropertyValue('--cometline-vh')).toBe('3.2px');
	expect(sent.at(-1)?.height).toBe(700);
});

it('pins a percentage height on the root element', () => {
	start('<style>html { height: 100%; }</style><p>App</p>');
	box(document.body, 400);
	loaded();
	expect(root.style.height).toContain('--cometline-vh');
	layout({ expanded: true });
	expect(root.style.height).toBe('');
});

it('uses the same policy for a filling frame and leaves its layout alone', () => {
	const policy = (doc: string) => doc.match(/Content-Security-Policy" content="([^"]+)"/)?.[1];
	const filled = artifactDocument('<p>x</p>', { fill: true });
	expect(policy(filled)).toBeTruthy();
	expect(policy(filled)).toBe(policy(artifactDocument('<p>x</p>')));

	document.body.innerHTML = '<div style="height: 50vh"></div>';
	box(document.body, 400);
	artifactBridge({ stage: 400, minStage: 280, max: 640, fill: true });
	loaded();
	expect(sent).toEqual([]);
	expect(document.querySelector('div')!.style.height).toBe('50vh');
});
