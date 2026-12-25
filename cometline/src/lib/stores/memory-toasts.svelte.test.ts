import { afterEach, expect, it } from 'vitest';
import { memoryToastStore } from './memory-toasts.svelte';
import { foreground } from './foreground.svelte';

afterEach(() => {
	for (const id of ['souma', 'minako']) {
		foreground.id = id;
		for (const toast of memoryToastStore.toasts) memoryToastStore.dismiss(toast.id);
	}
	foreground.id = 'minako';
});

it('only previews memory updates in the owning space', () => {
	foreground.id = 'souma';
	memoryToastStore.add([
		{ action: 'create', kind: 'note', content: 'old note' },
		{ action: 'create', kind: 'note', content: 'review', persona_id: 'souma' },
		{ action: 'create', kind: 'fact', content: 'Asia/Taipei', persona_id: 'minako' }
	]);
	expect(memoryToastStore.toasts.map((toast) => toast.preview)).toEqual(['review']);
	foreground.id = 'minako';
	expect(memoryToastStore.toasts.map((toast) => toast.preview)).toEqual([
		'old note',
		'Asia/Taipei'
	]);
});

it('keeps compaction notices visible in every space', () => {
	foreground.id = 'souma';
	memoryToastStore.addCompaction({
		type: 'memory_compaction_completed',
		before: 4,
		after: 2,
		trigger: 'manual'
	});
	expect(memoryToastStore.toasts.map((toast) => toast.action)).toEqual(['compact']);
	foreground.id = 'minako';
	expect(memoryToastStore.toasts.map((toast) => toast.action)).toEqual(['compact']);
});
