<script lang="ts">
	import { INTRO_WORDMARK, introTitle } from '#lib/features/shell/intro-timeline.js';

	let { now }: { now: number } = $props();

	const letters = Array.from(INTRO_WORDMARK);
	const title = $derived(introTitle(now));
</script>

<div class="card">
	<h1 class="wordmark" aria-label={INTRO_WORDMARK} style:translate="0 {title.rise}px">
		{#each letters as letter, i (i)}<span
				class={{ trail: i >= 5 }}
				style:opacity={title.letters[i]}
				aria-hidden="true">{letter}</span
			>{/each}
	</h1>
	<p
		class="tagline"
		style:opacity={title.tagline}
		style:translate="0 {10 * (1 - title.tagline)}px"
	>
		A thought, a task, a file — Cometline continues.
	</p>
</div>

<style>
	.card {
		text-align: center;
		user-select: none;
	}

	.wordmark {
		margin: 0;
		font-family:
			ui-rounded,
			'SF Pro Rounded',
			-apple-system,
			BlinkMacSystemFont,
			'Segoe UI',
			sans-serif;
		font-weight: 700;
		font-size: 76px;
		line-height: 1.1;
		letter-spacing: -1.5px;
		color: var(--intro-ink);
	}

	.trail {
		color: var(--intro-accent);
	}

	.tagline {
		margin: 10px 0 0;
		font-size: 21px;
		line-height: 1.3;
		color: var(--intro-ink);
	}
</style>
