import type { JobResource } from '#lib/client/cometmind.js';

export type JobExecutionPromptInput = Pick<JobResource, 'id' | 'description'> &
	Partial<Pick<JobResource, 'definition_of_done' | 'progress' | 'workspace_path'>>;

export function buildJobExecutionPrompt(
	job: JobExecutionPromptInput,
	sessionWorkspace?: string
): string {
	const dod = job.definition_of_done?.trim() || '(none specified)';
	const progress = job.progress?.trim();
	let prompt: string;
	if (progress) {
		prompt = `Please work on: ${job.description}\n\nDefinition of done: ${dod}\n\nPrevious progress (authoritative resume state):\n${progress}\n\nResume protocol (mandatory order):\n1. If previous progress already satisfies Definition of Done, call complete_job immediately with a final summary. Do NOT re-do finished work and stop on text only.\n2. Otherwise continue ONLY remaining work, call update_job with progress after each meaningful milestone, then complete_job or release_job.\n3. Ending without complete_job or release_job is a protocol violation.\n\n(Use job_id "${job.id}" when calling job tools.)`;
	} else {
		prompt = `Please work on: ${job.description}\n\nDefinition of done: ${dod}\n\nWhile working, call update_job with progress after each meaningful milestone (and before long tool runs) so another session can resume if this one stops. When finished, call complete_job with a final progress summary. Ending without complete_job or release_job is a protocol violation.\n\n(Use job_id "${job.id}" when calling job tools.)`;
	}
	const jobPath = job.workspace_path?.trim();
	const sessionPath = sessionWorkspace?.trim();
	if (jobPath && sessionPath && jobPath !== sessionPath) {
		prompt += `\n\nNote: this job targets workspace \`${jobPath}\` but this session uses \`${sessionPath}\`. Consider /change to fork into the correct workspace before editing files.`;
	}
	return prompt;
}
