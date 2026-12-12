import { describe, expect, it } from 'vitest';
import { buildJobExecutionPrompt } from './build-job-execution-prompt';

describe('buildJobExecutionPrompt', () => {
	it('includes description, DoD, and periodic update guidance', () => {
		const prompt = buildJobExecutionPrompt({
			id: 'job-1',
			description: 'Fix auth',
			definition_of_done: 'tests pass'
		});
		expect(prompt).toContain('Please work on: Fix auth');
		expect(prompt).toContain('Definition of done: tests pass');
		expect(prompt).toContain('after each meaningful milestone');
		expect(prompt).toContain('protocol violation');
		expect(prompt).toContain('job_id "job-1"');
		expect(prompt).not.toContain('Previous progress');
	});

	it('includes resume-first protocol when progress is present', () => {
		const prompt = buildJobExecutionPrompt({
			id: 'job-2',
			description: 'Ship feature',
			progress: 'Middleware done; tests red.'
		});
		expect(prompt).toContain('Previous progress (authoritative resume state):');
		expect(prompt).toContain('Middleware done; tests red.');
		expect(prompt).toContain('Resume protocol (mandatory order):');
		expect(prompt).toContain('call complete_job immediately');
		expect(prompt).not.toContain('Continue from here.');
	});

	it('appends the workspace note only when the paths differ', () => {
		const same = buildJobExecutionPrompt(
			{ id: 'job-1', description: 'Fix auth', workspace_path: '/a' },
			'/a'
		);
		expect(same).not.toContain('this job targets workspace');
		const different = buildJobExecutionPrompt(
			{ id: 'job-1', description: 'Fix auth', workspace_path: '/job' },
			'/session'
		);
		expect(different).toContain('this job targets workspace `/job`');
		expect(different).toContain('this session uses `/session`');
	});
});
