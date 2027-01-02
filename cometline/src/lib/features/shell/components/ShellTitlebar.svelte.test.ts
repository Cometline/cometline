// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import type { ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ShellTitlebar from './ShellTitlebar.svelte';

const longTitle = `Orb: ${'a very long handoff session title '.repeat(6).trim()}`;

function renderTitlebar(overrides: Partial<ComponentProps<typeof ShellTitlebar>> = {}) {
	const onRename = vi.fn();
	render(ShellTitlebar, {
		label: longTitle,
		renamable: true,
		titleAttr: `${longTitle} — Double-click to rename`,
		activeSessionId: 'session-1',
		onRename,
		...overrides
	});
	return { onRename };
}

describe('ShellTitlebar', () => {
	beforeEach(() => {
		vi.stubGlobal(
			'ResizeObserver',
			class {
				observe() {}
				unobserve() {}
				disconnect() {}
			}
		);
	});

	afterEach(() => {
		cleanup();
		vi.unstubAllGlobals();
	});

	it('shows the full title in a wrapping tooltip on hover', async () => {
		renderTitlebar();
		const title = screen.getByRole('button', { name: `Rename session: ${longTitle}` });
		expect(title).toHaveTextContent(longTitle);
		expect(title).not.toHaveAttribute('title');

		await fireEvent.mouseEnter(title.parentElement!);
		const tooltip = await waitFor(() => screen.getByRole('tooltip'));
		expect(tooltip).toHaveTextContent(`${longTitle} — Double-click to rename`);
		expect(tooltip).toHaveClass('wrap');

		await fireEvent.mouseLeave(title.parentElement!);
		expect(screen.queryByRole('tooltip')).toBeNull();
	});

	it('falls back to the label when no tooltip text is given', async () => {
		renderTitlebar({ titleAttr: '' });
		const title = screen.getByRole('button', { name: `Rename session: ${longTitle}` });

		await fireEvent.focusIn(title);
		expect(await waitFor(() => screen.getByRole('tooltip'))).toHaveTextContent(longTitle);
	});

	it('starts renaming on double-click', async () => {
		const { onRename } = renderTitlebar();
		await fireEvent.dblClick(
			screen.getByRole('button', { name: `Rename session: ${longTitle}` })
		);
		expect(onRename).toHaveBeenCalledOnce();
	});

	it('renders a fixed page label without a rename control', () => {
		renderTitlebar({ label: 'Jobs', renamable: false });
		expect(screen.getByText('Jobs').tagName).toBe('SPAN');
		expect(screen.queryByRole('button', { name: /Rename session/ })).toBeNull();
	});
});
