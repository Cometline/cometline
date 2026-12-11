export interface AskOption {
	label: string;
	description: string;
}

export interface AskQuestion {
	header: string;
	question: string;
	options: AskOption[];
	multiple: boolean;
}

export interface AskUserRequest {
	id: string;
	questions: AskQuestion[];
}

function readString(value: unknown): string {
	return typeof value === 'string' ? value.trim() : '';
}

function readOptions(value: unknown): AskOption[] {
	if (!Array.isArray(value)) return [];
	return value.flatMap((item) => {
		if (!item || typeof item !== 'object') return [];
		const record = item as Record<string, unknown>;
		const label = readString(record.label);
		if (!label || label.toLowerCase() === 'other') return [];
		return [{ label, description: readString(record.description) }];
	});
}

export type AskUserAnswer = { selected: string[]; other?: string };

export function askUserAnswers(
	questions: AskQuestion[],
	picks: { selected: string[]; other: string; useOther: boolean }[]
): AskUserAnswer[] | null {
	const answers = questions.map((_, index) => {
		const pick = picks[index] ?? { selected: [], other: '', useOther: false };
		if (pick.useOther) {
			const other = pick.other.trim();
			if (!other) return null;
			return { selected: [], other };
		}
		if (pick.selected.length === 0) return null;
		return { selected: [...pick.selected] };
	});
	if (answers.some((answer) => answer == null)) return null;
	return answers as AskUserAnswer[];
}

export function parseAskUser(input: unknown, toolCallId: string): AskUserRequest | null {
	if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
	const raw = (input as Record<string, unknown>).questions;
	if (!Array.isArray(raw) || raw.length === 0) return null;
	const questions = raw.flatMap((item) => {
		if (!item || typeof item !== 'object') return [];
		const record = item as Record<string, unknown>;
		const header = readString(record.header);
		const question = readString(record.question);
		const options = readOptions(record.options);
		if (!header || !question || options.length < 2) return [];
		return [
			{
				header,
				question,
				options,
				multiple: record.multiple === true
			}
		];
	});
	if (questions.length === 0) return null;
	return { id: toolCallId, questions };
}

export interface TodoItem {
	id: string;
	content: string;
	status: 'pending' | 'in_progress' | 'completed';
}

export function parseTodos(output: string | undefined): TodoItem[] {
	if (!output?.trim()) return [];
	try {
		const parsed: unknown = JSON.parse(output);
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
		const raw = (parsed as Record<string, unknown>).todos;
		if (!Array.isArray(raw)) return [];
		return raw.flatMap((item) => {
			if (!item || typeof item !== 'object') return [];
			const record = item as Record<string, unknown>;
			const id = readString(record.id);
			const content = readString(record.content);
			const status = readString(record.status);
			if (!id || !content) return [];
			if (status !== 'pending' && status !== 'in_progress' && status !== 'completed')
				return [];
			return [{ id, content, status }];
		});
	} catch {
		return [];
	}
}
