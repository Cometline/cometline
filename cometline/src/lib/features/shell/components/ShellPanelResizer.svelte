<script lang="ts">
	let {
		resizing,
		onPointerDown,
		onPointerMove,
		onPointerUp,
		onKeydown
	}: {
		resizing: boolean;
		onPointerDown: (event: PointerEvent) => void;
		onPointerMove: (event: PointerEvent) => void;
		onPointerUp: (event: PointerEvent) => void;
		onKeydown: (event: KeyboardEvent) => void;
	} = $props();
</script>

<div
	class="panel-resizer"
	class:resizing
	role="slider"
	aria-valuemin={0}
	aria-valuemax={100}
	aria-valuenow={50}
	aria-orientation="vertical"
	aria-label="Resize workspace panel"
	tabindex="0"
	onpointerdown={onPointerDown}
	onpointermove={onPointerMove}
	onpointerup={onPointerUp}
	onpointercancel={onPointerUp}
	onkeydown={onKeydown}
></div>

<style>
	.panel-resizer {
		flex: 0 0 auto;
		width: 12px;
		margin: 0 -3px 0 -9px;
		z-index: 2;
		cursor: col-resize;
		align-self: stretch;
		background: transparent;
		position: relative;
	}

	.panel-resizer::before {
		content: '';
		position: absolute;
		top: 50%;
		left: 50%;
		transform: translate(-50%, -50%);
		width: 4px;
		height: 36px;
		border-radius: var(--radius-pill);
		opacity: 0;
		transition: opacity var(--duration-fast) var(--ease-smooth);
	}

	.panel-resizer:hover::before,
	.panel-resizer:focus-visible::before,
	.panel-resizer.resizing::before {
		opacity: 1;
	}

	.panel-resizer:focus-visible {
		outline: none;
	}

	@media (max-width: 900px) {
		.panel-resizer {
			display: none;
		}
	}
</style>
