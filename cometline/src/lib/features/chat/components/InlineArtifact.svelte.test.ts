// @vitest-environment jsdom
import { fireEvent, render } from '@testing-library/svelte';
import { expect, it } from 'vitest';
import InlineArtifact from './InlineArtifact.svelte';

const props = { title: 'Demo', html: '<script>document.body.innerText = "Demo"</script>' };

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
	expect(frame.style.height).toBe('900px');
});
