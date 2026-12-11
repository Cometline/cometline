import { describe, expect, it } from 'vitest';
import { parseAskUser, parseTodos } from './parse-ask-user';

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

describe('parseTodos', () => {
	it('reads the tool output list', () => {
		expect(
			parseTodos('{"todos":[{"id":"a","content":"Read","status":"completed"}]}')
		).toEqual([{ id: 'a', content: 'Read', status: 'completed' }]);
	});
});
