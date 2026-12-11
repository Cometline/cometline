import { describe, expect, it } from 'vitest';
import { askUserAnswers, parseAskUser, parseTodos } from './parse-ask-user';

describe('parseAskUser', () => {
	it('drops a model-supplied Other option', () => {
		const parsed = parseAskUser(
			{
				questions: [
					{
						header: 'Pick',
						question: 'Which?',
						options: [{ label: 'One' }, { label: 'Two' }, { label: 'Other' }]
					}
				]
			},
			'call-1'
		);
		expect(parsed?.questions[0].options.map((option) => option.label)).toEqual(['One', 'Two']);
	});
});

describe('askUserAnswers', () => {
	const questions = [
		{
			header: 'Style',
			question: 'How?',
			options: [
				{ label: 'deslop', description: '' },
				{ label: 'tdd', description: '' }
			],
			multiple: true
		},
		{
			header: 'Other',
			question: 'Anything else?',
			options: [
				{ label: 'yes', description: '' },
				{ label: 'no', description: '' }
			],
			multiple: false
		}
	];

	it('posts one object per question, including an empty selected array with other', () => {
		expect(
			askUserAnswers(questions, [
				{ selected: ['deslop', 'tdd'], other: '', useOther: false },
				{ selected: [], other: '  show the work  ', useOther: true }
			])
		).toEqual([{ selected: ['deslop', 'tdd'] }, { selected: [], other: 'show the work' }]);
	});

	it('returns null when a question has no pick', () => {
		expect(
			askUserAnswers(questions, [
				{ selected: ['deslop'], other: '', useOther: false },
				{ selected: [], other: '', useOther: false }
			])
		).toBeNull();
	});
});

describe('parseTodos', () => {
	it('reads the tool output list', () => {
		expect(parseTodos('{"todos":[{"id":"a","content":"Read","status":"completed"}]}')).toEqual([
			{ id: 'a', content: 'Read', status: 'completed' }
		]);
	});
});
