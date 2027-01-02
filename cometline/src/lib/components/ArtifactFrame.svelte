<script lang="ts">
	import { ARTIFACT_MAX_HEIGHT } from '#lib/artifacts/artifact-bounds.js';
	import { ARTIFACT_SANDBOX, artifactDocument } from '#lib/artifacts/artifact-document.js';

	let {
		title,
		html,
		fill = false,
		expanded = false,
		hidden = false,
		height,
		onSize,
		onError,
		onEscape,
		onKey,
		onFocus
	}: {
		title: string;
		html: string;
		/** Fill the parent instead of fitting the content height. */
		fill?: boolean;
		expanded?: boolean;
		hidden?: boolean;
		height?: number;
		onSize?: (data: unknown) => void;
		onError?: () => void;
		onEscape?: () => void;
		onKey?: (event: KeyboardEvent) => void;
		onFocus?: () => void;
	} = $props();

	let frame = $state<HTMLIFrameElement>();
	const documentHtml = $derived(artifactDocument(html, { fill }));

	function syncLayout() {
		if (fill || !frame?.contentWindow) return;
		const limit = expanded ? NaN : parseFloat(getComputedStyle(frame).maxHeight);
		frame.contentWindow.postMessage(
			{
				type: 'artifact-layout',
				expanded,
				limit: Number.isFinite(limit) ? Math.min(limit, ARTIFACT_MAX_HEIGHT) : undefined
			},
			'*'
		);
	}

	$effect(() => {
		void expanded;
		syncLayout();
	});

	function receive(event: MessageEvent) {
		if (
			!frame?.contentWindow ||
			event.source !== frame.contentWindow ||
			event.origin !== 'null'
		)
			return;
		const data = event.data ?? {};
		if (data.type === 'artifact-size') onSize?.(data);
		else if (data.type === 'artifact-error') onError?.();
		else if (data.type === 'artifact-escape') onEscape?.();
		else if (
			data.type === 'artifact-key' &&
			onKey &&
			typeof data.key === 'string' &&
			document.activeElement === frame
		) {
			onKey(
				new KeyboardEvent('keydown', {
					key: data.key,
					code: typeof data.code === 'string' ? data.code : '',
					metaKey: data.metaKey === true,
					ctrlKey: data.ctrlKey === true,
					altKey: data.altKey === true,
					shiftKey: data.shiftKey === true
				})
			);
		}
	}

	// Pointer and focus events inside a cross-origin frame never reach the host.
	function checkFocus() {
		if (!onFocus) return;
		setTimeout(() => {
			if (frame && document.activeElement === frame) onFocus();
		});
	}
</script>

<svelte:window onmessage={receive} onresize={syncLayout} onblur={checkFocus} />

<iframe
	class={{ fill: fill || expanded }}
	{hidden}
	bind:this={frame}
	{title}
	sandbox={ARTIFACT_SANDBOX}
	referrerpolicy="no-referrer"
	srcdoc={documentHtml}
	onload={syncLayout}
	style:height={fill || height === undefined ? undefined : `${height}px`}
></iframe>

<style>
	iframe:not([hidden]) {
		display: block;
		width: 100%;
		max-height: var(--chat-artifact-max-height);
		border: 0;
	}
	iframe.fill:not([hidden]) {
		flex: 1;
		min-height: 0;
		max-height: none;
	}
</style>
