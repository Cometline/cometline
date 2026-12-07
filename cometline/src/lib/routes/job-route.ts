import { goto } from '$app/navigation';
import { resolve } from '$app/paths';

export function gotoJob(jobId: string): Promise<void> {
	return goto(`${resolve('jobs')}?job=${encodeURIComponent(jobId)}`);
}
