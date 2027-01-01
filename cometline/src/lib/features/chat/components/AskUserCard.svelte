<script lang="ts">
	import { onMount } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';
	import { answerQuestion } from '#lib/client/cometmind.js';
	import { askUserAnswers, type AskUserRequest } from '#lib/features/chat/parse-ask-user.js';

	let {
		request,
		sessionId,
		answered = false
	}: {
		request: AskUserRequest;
		sessionId: string;
		answered?: boolean;
	} = $props();

	type Pick = { selected: string[]; other: string; useOther: boolean };
	const saved = new SvelteMap<number, Pick>();
	let picks = $state<Pick[]>([]);
	let step = $state(0);
	let cursor = $state(0);
	let phase = $state<'idle' | 'sending' | 'sent' | 'error'>('idle');
	let error = $state('');
	let otherRef = $state<HTMLInputElement | null>(null);
	let cardRef = $state<HTMLDivElement | null>(null);
	let composing = false;

	$effect(() => {
		void request.id;
		picks = request.questions.map(() => ({ selected: [], other: '', useOther: false }));
		step = 0;
		cursor = 0;
		queueMicrotask(() => cardRef?.focus());
	});

	const locked = $derived(answered || phase === 'sent' || phase === 'sending');
	const question = $derived(request.questions[step]);

	function setPick(index: number, next: Pick) {
		saved.set(index, next);
		picks = picks.map((pick, i) => (i === index ? next : pick));
	}

	function toggle(index: number, label: string) {
		if (locked) return;
		const current = picks[index] ?? { selected: [], other: '', useOther: false };
		const multiple = request.questions[index]?.multiple;
		if (multiple) {
			const selected = current.selected.includes(label)
				? current.selected.filter((item) => item !== label)
				: [...current.selected, label];
			setPick(index, { ...current, selected, useOther: false });
			return;
		}
		setPick(index, { ...current, selected: [label], useOther: false });
	}

	function chooseOther(index: number) {
		if (locked) return;
		const current = picks[index] ?? { selected: [], other: '', useOther: false };
		setPick(index, { ...current, selected: [], useOther: true });
		queueMicrotask(() => otherRef?.focus());
	}

	function composingEnter(event: KeyboardEvent) {
		// IME confirm (Chinese candidate pick) also fires Enter. The composition
		// flag covers WebKit, which often leaves isComposing false on that keydown.
		// keyCode 229 is the same case when composition events never arrive.
		return composing || event.isComposing || event.keyCode === 229;
	}

	function onKeydown(event: KeyboardEvent) {
		if (locked || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
		const typing =
			event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement;
		if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
			if (typing) return;
			event.preventDefault();
			const next = step + (event.key === 'ArrowRight' ? 1 : -1);
			if (next >= 0 && next < request.questions.length) {
				step = next;
				cursor = 0;
				queueMicrotask(() =>
					cardRef
						?.querySelector('.question.current')
						?.scrollIntoView({ block: 'nearest' })
				);
			}
			return;
		}
		if (event.key === 'Enter' && !event.shiftKey) {
			if (composingEnter(event)) return;
			event.preventDefault();
			const onOther = cursor === (question?.options.length ?? -1);
			if (!typing && !otherRef && onOther) {
				chooseOther(step);
				return;
			}
			advance();
			return;
		}
		if (typing) return;
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			const count = (question?.options.length ?? 0) + 1;
			cursor =
				event.key === 'ArrowDown'
					? Math.min(cursor + 1, count - 1)
					: Math.max(cursor - 1, 0);
			queueMicrotask(() =>
				cardRef?.querySelector('.option.cursor')?.scrollIntoView({ block: 'nearest' })
			);
			return;
		}
		if (event.key === ' ') {
			event.preventDefault();
			activate(cursor);
			return;
		}
		const digit = Number(event.key);
		if (!Number.isInteger(digit) || digit < 1 || digit > 9) return;
		event.preventDefault();
		activate(digit - 1);
	}

	function activate(index: number) {
		if (!question) return;
		if (index === question.options.length) {
			chooseOther(step);
			return;
		}
		const option = question.options[index];
		if (option) toggle(step, option.label);
	}

	function advance() {
		if (step < request.questions.length - 1) {
			step += 1;
			return;
		}
		void submit();
	}

	async function submit() {
		if (locked || !sessionId) return;
		const answers = askUserAnswers(
			request.questions,
			request.questions.map(
				(_, index) =>
					saved.get(index) ?? picks[index] ?? { selected: [], other: '', useOther: false }
			)
		);
		if (!answers) {
			error = 'Pick an option before sending.';
			return;
		}
		phase = 'sending';
		error = '';
		try {
			await answerQuestion(sessionId, request.id, answers);
			phase = 'sent';
		} catch {
			phase = 'error';
			error = 'Could not send the answer.';
		}
	}

	function onCompositionStart() {
		composing = true;
	}

	function onCompositionEnd() {
		// Defer so the confirm Enter, which can arrive with isComposing already false, still sees the flag.
		setTimeout(() => {
			composing = false;
		}, 0);
	}

	onMount(() => {
		window.addEventListener('keydown', onKeydown);
		return () => window.removeEventListener('keydown', onKeydown);
	});
</script>

<div class="ask-card settings-ui" tabindex="-1" bind:this={cardRef}>
	{#each request.questions as question, index (question.header)}
		<section class="question" class:current={index === step}>
			<p class="card-eyebrow">{question.header} · {index + 1}/{request.questions.length}</p>
			<p class="prompt">{question.question}</p>
			<div class="options" role="listbox" aria-label={question.header}>
				{#each question.options as option, optionIndex (option.label)}
					<button
						type="button"
						class="option"
						class:selected={picks[index]?.selected.includes(option.label)}
						class:cursor={index === step && cursor === optionIndex}
						disabled={locked}
						onclick={() => toggle(index, option.label)}
					>
						<span class="key"
							>{picks[index]?.selected.includes(option.label)
								? '✓'
								: optionIndex + 1}</span
						>
						<span>
							<span class="label">{option.label}</span>
							{#if option.description}
								<span class="desc">{option.description}</span>
							{/if}
						</span>
					</button>
				{/each}
				<button
					type="button"
					class="option"
					class:selected={picks[index]?.useOther}
					class:cursor={index === step && cursor === question.options.length}
					disabled={locked}
					onclick={() => chooseOther(index)}
				>
					<span class="key"
						>{picks[index]?.useOther ? '✓' : question.options.length + 1}</span
					>
					<span class="label">Other</span>
				</button>
				{#if picks[index]?.useOther}
					<input
						bind:this={otherRef}
						class="other-input"
						oncompositionstart={onCompositionStart}
						oncompositionend={onCompositionEnd}
						value={picks[index]?.other ?? ''}
						oninput={(event) =>
							setPick(index, {
								...(picks[index] ?? { selected: [], other: '', useOther: true }),
								other: event.currentTarget.value,
								useOther: true
							})}
						placeholder="Type your own answer"
						disabled={locked}
					/>
				{/if}
			</div>
		</section>
	{/each}
	{#if error}<p class="card-error">{error}</p>{/if}
	{#if phase === 'sent' || answered}
		<p class="card-muted">Answered.</p>
	{:else}
		<div class="footer">
			<p class="keys"><kbd>←</kbd><kbd>→</kbd> switch question</p>
			<button type="button" class="primary" disabled={locked} onclick={advance}>
				{phase === 'sending'
					? 'Sending…'
					: step < request.questions.length - 1
						? 'Next'
						: 'Send'}
				<kbd>Enter</kbd>
			</button>
		</div>
	{/if}
</div>

<style>
	.ask-card {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: var(--space-10);
		min-height: 0;
		outline: none;
	}

	.question {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: var(--space-6);
		min-height: 0;
	}

	.question:not(.current) {
		display: none;
	}

	.card-eyebrow {
		margin: 0;
		font-size: 10px;
		font-weight: 700;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: var(--text-soft);
	}

	.prompt {
		margin: 0;
		color: var(--text-main);
		font-size: 13px;
		line-height: 1.4;
	}

	.options {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: var(--space-4);
		min-height: 0;
		overflow: auto;
	}

	.option {
		display: flex;
		gap: var(--space-8);
		align-items: flex-start;
		padding: var(--space-6) var(--space-8);
		border: 1px solid transparent;
		border-radius: var(--radius-8);
		background: transparent;
		color: var(--text-main);
		text-align: left;
		cursor: pointer;
	}

	.option:hover {
		background: var(--ink-alpha-4);
	}

	.option.selected {
		background: var(--hero-composer-glow-soft);
		color: var(--text-main);
	}

	.option.cursor {
		border-color: var(--hero-composer-glow-ring);
	}

	.option.selected .key {
		color: var(--hero-composer-glow-color);
	}

	.key {
		flex: 0 0 auto;
		min-width: 1rem;
		padding-top: var(--space-1);
		color: var(--text-soft);
		font-size: 10px;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}

	.label,
	.desc {
		display: block;
	}

	.label {
		font-size: 12px;
		line-height: 1.35;
	}

	.desc {
		margin-top: var(--space-1);
		color: var(--text-muted);
		font-size: 11px;
		line-height: 1.35;
	}

	.other-input {
		width: 100%;
		padding: var(--space-6) var(--space-8);
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-8);
		background: transparent;
		color: var(--text-main);
		font: inherit;
		font-size: 12px;
	}

	.card-error,
	.card-muted {
		margin: 0;
		font-size: 11px;
	}

	.card-error {
		color: var(--status-error);
	}

	.card-muted {
		color: var(--text-muted);
	}

	.footer {
		display: flex;
		flex: 0 0 auto;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-8);
	}

	.keys {
		display: flex;
		align-items: center;
		gap: var(--space-4);
		margin: 0;
		color: var(--text-muted);
		font-size: 11px;
	}

	kbd {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 1.1rem;
		padding: var(--space-1) var(--space-5);
		border: 1px solid var(--border-soft);
		border-radius: var(--radius-5);
		color: var(--text-muted);
		font: inherit;
		font-size: 11px;
		line-height: 1.3;
	}

	.primary {
		display: inline-flex;
		align-items: center;
		gap: var(--space-6);
		align-self: flex-end;
		height: 26px;
		padding: 0 var(--space-10);
		border: none;
		border-radius: var(--radius-6);
		background: var(--ink-alpha-4);
		color: var(--text-main);
		font: inherit;
		font-size: 12px;
		cursor: pointer;
	}

	.primary:hover:not(:disabled) {
		background: var(--ink-alpha-7);
	}
</style>
