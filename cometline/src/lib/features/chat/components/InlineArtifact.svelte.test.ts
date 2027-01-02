// @vitest-environment jsdom
import { fireEvent, render } from '@testing-library/svelte';
import { beforeEach, expect, it, vi } from 'vitest';
import {
	ARTIFACT_DEFAULT_HEIGHT,
	ARTIFACT_MAX_HEIGHT,
	ARTIFACT_MIN_HEIGHT,
	ARTIFACT_PROBE_MS,
	ARTIFACT_STAGE_HEIGHT,
	clearArtifactSizes
} from '../artifact-size';
import InlineArtifact from './InlineArtifact.svelte';

const props = { title: 'Demo', html: '<script>document.body.innerText = "Demo"</script>' };

beforeEach(clearArtifactSizes);

it('isolates scripts, preserves the frame across source view, and tears it down on stop', async () => {
	const { container, getByRole } = render(InlineArtifact, { props });
	const click = (name: string) => fireEvent.click(getByRole('button', { name }));
	const frame = container.querySelector('iframe')!;
	expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
	const head = frame.srcdoc.split(props.html)[0];
	expect(head).toContain("default-src 'none'");
	expect(head).toContain("connect-src 'none'");
	await click('View source');
	expect(container.querySelector('code')?.textContent).toBe(props.html);
	expect(container.querySelector('script')).toBeNull();
	await click('Show preview');
	expect(container.querySelector('iframe')).toBe(frame);
	await click('Restart preview');
	expect(container.querySelector('iframe')).not.toBe(frame);
	await click('Stop preview');
	expect(container.querySelector('iframe')).toBeNull();
	await click('Run preview');
	expect(container.querySelector('iframe')?.srcdoc).toContain(props.html);
});

it('only accepts bounded resize messages from its own sandbox', async () => {
	const { container } = render(InlineArtifact, { props });
	const frame = container.querySelector('iframe')!;
	const send = (height: number, source = frame.contentWindow, origin = 'null') =>
		fireEvent(
			window,
			new MessageEvent('message', { source, origin, data: { type: 'artifact-size', height } })
		);
	await send(300);
	expect(frame.style.height).toBe('300px');
	await send(410, window);
	await send(430, frame.contentWindow, 'https://example.org');
	await send(Infinity);
	expect(frame.style.height).toBe('300px');
	await send(99999);
	expect(frame.style.height).toBe(`${ARTIFACT_MAX_HEIGHT}px`);
});

function report(frame: HTMLIFrameElement, data: Record<string, unknown>) {
	return fireEvent(
		window,
		new MessageEvent('message', {
			source: frame.contentWindow,
			origin: 'null',
			data: { type: 'artifact-size', ...data }
		})
	);
}

it('enforces the minimum height and ignores malformed reports', async () => {
	const { container } = render(InlineArtifact, { props });
	const frame = container.querySelector('iframe')!;
	expect(frame.style.height).toBe(`${ARTIFACT_DEFAULT_HEIGHT}px`);
	await report(frame, { height: 12 });
	expect(frame.style.height).toBe(`${ARTIFACT_MIN_HEIGHT}px`);
	for (const height of ['300', -1, 0, NaN, null]) await report(frame, { height });
	expect(frame.style.height).toBe(`${ARTIFACT_MIN_HEIGHT}px`);
});

it('restores the measured height when a virtualized turn remounts', async () => {
	const first = render(InlineArtifact, { props });
	await report(first.container.querySelector('iframe')!, {
		height: 420,
		viewport: 240,
		width: 600
	});
	first.unmount();
	const second = render(InlineArtifact, { props });
	const frame = second.container.querySelector('iframe')!;
	expect(frame.style.height).toBe('420px');
	expect(frame.getAttribute('loading')).toBeNull();
	second.unmount();
	const other = render(InlineArtifact, { props: { title: 'Other', html: '<p>Other</p>' } });
	expect(other.container.querySelector('iframe')!.style.height).toBe(
		`${ARTIFACT_DEFAULT_HEIGHT}px`
	);
});

it('freezes a growth feedback loop', async () => {
	vi.useFakeTimers();
	try {
		const { container } = render(InlineArtifact, {
			props: { title: 'Loop', html: '<script>resize(innerHeight)</script>' }
		});
		const frame = container.querySelector('iframe')!;
		for (let i = 0; i < 12; i++) {
			const viewport = parseFloat(frame.style.height);
			await report(frame, { height: viewport + 20, viewport, width: 600 });
			await vi.advanceTimersByTimeAsync(i < 3 ? 20 : ARTIFACT_PROBE_MS);
		}
		expect(frame.style.height).toBe(`${ARTIFACT_STAGE_HEIGHT}px`);
	} finally {
		vi.useRealTimers();
	}
});

it('keeps the inline height while expanded', async () => {
	const proto = HTMLDialogElement.prototype;
	const { show, showModal, close } = proto;
	proto.show = proto.showModal = proto.close = () => {};
	try {
		const { container, getByRole } = render(InlineArtifact, { props });
		const frame = container.querySelector('iframe')!;
		const post = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {});
		await report(frame, { height: 300 });
		await fireEvent.click(getByRole('button', { name: 'Expand preview' }));
		expect(post).toHaveBeenLastCalledWith(
			expect.objectContaining({ type: 'artifact-layout', expanded: true }),
			'*'
		);
		await report(frame, { height: 600 });
		expect(frame.style.height).toBe('300px');
		await fireEvent.click(getByRole('button', { name: 'Restore preview' }));
		expect(post).toHaveBeenLastCalledWith(
			expect.objectContaining({ type: 'artifact-layout', expanded: false }),
			'*'
		);
		await report(frame, { height: 310 });
		expect(frame.style.height).toBe('310px');
	} finally {
		Object.assign(proto, { show, showModal, close });
	}
});

it('offers the workspace panel only when one is available', async () => {
	const alone = render(InlineArtifact, { props });
	expect(alone.queryByRole('button', { name: 'Open in workspace panel' })).toBeNull();
	expect(alone.getByRole('button', { name: 'Expand preview' })).toBeTruthy();
	alone.unmount();

	const onOpenInPanel = vi.fn();
	const { getByRole } = render(InlineArtifact, { props: { ...props, onOpenInPanel } });
	await fireEvent.click(getByRole('button', { name: 'Open in workspace panel' }));
	expect(onOpenInPanel).toHaveBeenCalledOnce();
});

it('collapses to the header row and keeps the same frame', async () => {
	const { container, getByRole, queryByRole } = render(InlineArtifact, { props });
	const frame = container.querySelector('iframe')!;
	await report(frame, { height: 320 });
	await fireEvent.click(getByRole('button', { name: 'View source' }));

	const collapse = getByRole('button', { name: 'Collapse inline preview' });
	expect(collapse).toHaveAttribute('aria-expanded', 'true');
	await fireEvent.click(collapse);
	const dialog = container.querySelector('dialog')!;
	expect(dialog).toHaveTextContent('Demo');
	expect(container.querySelector('pre')).toBeNull();
	expect(queryByRole('button', { name: 'Expand preview' })).toBeNull();
	expect(container.querySelector('iframe')).toBe(frame);
	expect(frame.hidden).toBe(true);

	await fireEvent.click(getByRole('button', { name: 'Expand inline preview' }));
	expect(container.querySelector('pre')).not.toBeNull();
	await fireEvent.click(getByRole('button', { name: 'Show preview' }));
	expect(container.querySelector('iframe')).toBe(frame);
	expect(frame.hidden).toBe(false);
	expect(frame.style.height).toBe('320px');
});
