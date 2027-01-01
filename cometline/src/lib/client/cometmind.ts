import {
	abortSession as abortSessionApi,
	compactMemory as compactMemoryApi,
	compactMemoryPreview as compactMemoryPreviewApi,
	compactSessionContext as compactSessionContextApi,
	clearSession as clearSessionApi,
	createHandoff as createHandoffApi,
	createMemory as createMemoryApi,
	createSession as createSessionApi,
	createWorkspace as createWorkspaceApi,
	forkSession as forkSessionApi,
	deleteMemory as deleteMemoryApi,
	deleteSession as deleteSessionApi,
	deleteSkill as deleteSkillApi,
	getSkill as getSkillApi,
	getSkillDraft as getSkillDraftApi,
	updateSkill as updateSkillApi,
	updateSkillDraft as updateSkillDraftApi,
	getMemorySettings as getMemorySettingsApi,
	getSession as getSessionApi,
	getSessionMessages as getSessionMessagesApi,
	listChildSessions as listChildSessionsApi,
	listSkillDrafts as listSkillDraftsApi,
	listMemories as listMemoriesApi,
	lookupModelCatalog as lookupModelCatalogApi,
	listSessions as listSessionsApi,
	listSkills as listSkillsApi,
	listMcpServers as listMcpServersApi,
	listMcpTools as listMcpToolsApi,
	listWorkspaces as listWorkspacesApi,
	deleteWorkspace as deleteWorkspaceApi,
	pruneWorkspaces as pruneWorkspacesApi,
	listWorkspaceFiles as listWorkspaceFilesApi,
	listWorkspaceFileChildren as listWorkspaceFileChildrenApi,
	searchWorkspaceFiles as searchWorkspaceFilesApi,
	searchWikiFiles as searchWikiFilesApi,
	getWorkspaceGitStatus as getWorkspaceGitStatusApi,
	getWorkspaceGitGraph as getWorkspaceGitGraphApi,
	getWorkspaceGitCommitDetail as getWorkspaceGitCommitDetailApi,
	getWorkspaceGitDiff as getWorkspaceGitDiffApi,
	checkoutWorkspaceGit as checkoutWorkspaceGitApi,
	fetchWorkspaceGit as fetchWorkspaceGitApi,
	listWorkspaceGitRemotes as listWorkspaceGitRemotesApi,
	pushWorkspaceGit as pushWorkspaceGitApi,
	pushWorkspaceGitTags as pushWorkspaceGitTagsApi,
	createWorkspaceGitBranch as createWorkspaceGitBranchApi,
	renameWorkspaceGitBranch as renameWorkspaceGitBranchApi,
	deleteWorkspaceGitBranch as deleteWorkspaceGitBranchApi,
	createWorkspaceGitTag as createWorkspaceGitTagApi,
	renameWorkspaceGitTag as renameWorkspaceGitTagApi,
	deleteWorkspaceGitTag as deleteWorkspaceGitTagApi,
	stageWorkspaceGitPaths as stageWorkspaceGitPathsApi,
	unstageWorkspaceGitPaths as unstageWorkspaceGitPathsApi,
	discardWorkspaceGitPaths as discardWorkspaceGitPathsApi,
	commitWorkspaceGit as commitWorkspaceGitApi,
	readWorkspaceFileContent as readWorkspaceFileContentApi,
	writeWorkspaceFileContent as writeWorkspaceFileContentApi,
	listWikiFiles as listWikiFilesApi,
	listWikiFileChildren as listWikiFileChildrenApi,
	listWikiFileBacklinks as listWikiFileBacklinksApi,
	readWikiFileContent as readWikiFileContentApi,
	writeWikiFileContent as writeWikiFileContentApi,
	patchSession as patchSessionApi,
	putMemorySettings as putMemorySettingsApi,
	runStorageRetention as runStorageRetentionApi,
	runStorageBackup as runStorageBackupApi,
	reconnectMcpServer as reconnectMcpServerApi,
	testMcpServer as testMcpServerApi,
	rejectSkillDraft as rejectSkillDraftApi,
	promoteSkillDraft as promoteSkillDraftApi,
	startMcpOAuth as startMcpOAuthApi,
	searchMemories as searchMemoriesApi,
	searchSpace as searchSpaceApi,
	syncSkills as syncSkillsApi,
	listJobs as listJobsApi,
	createJob as createJobApi,
	getJob as getJobApi,
	updateJob as updateJobApi,
	deleteJob as deleteJobApi,
	claimJob as claimJobApi,
	listJobEvents as listJobEventsApi,
	archiveJob as archiveJobApi,
	unarchiveJob as unarchiveJobApi,
	unblockJob as unblockJobApi,
	listScheduledJobs as listScheduledJobsApi,
	createScheduledJob as createScheduledJobApi,
	updateScheduledJob as updateScheduledJobApi,
	runScheduledJobNow as runScheduledJobNowApi,
	deleteScheduledJob as deleteScheduledJobApi,
	listInboxMessages as listInboxMessagesApi,
	getInboxSummary as getInboxSummaryApi,
	replyInboxMessage as replyInboxMessageApi,
	dismissInboxMessage as dismissInboxMessageApi,
	listMedia as listMediaApi,
	deleteMedia as deleteMediaApi,
	getUsageSummary as getUsageSummaryApi,
	getUsageSeries as getUsageSeriesApi,
	listUsageEvents as listUsageEventsApi
} from '#lib/generated/cometmind-api/index.js';
import type {
	CompactMemoryPreviewResponse,
	ContextCompactionResult,
	MemoryCompactionResult,
	CreateHandoffRequest,
	CreateMemoryRequest,
	CreateSessionRequest,
	HandoffCard,
	ListJobsData,
	ListMediaData,
	ListMemoriesResponse,
	ListSkillsResponse,
	McpReconnectResponse,
	McpServerStatus,
	McpTestResult,
	McpToolInfo,
	MemoryResource,
	Skill,
	SkillDetailResponse,
	SkillDraft,
	SkillDraftDetailResponse,
	MemorySettings as MemorySettingsWire,
	PostMessageRequest,
	RunStorageRetentionResponse,
	RunStorageBackupResponse,
	Session,
	SessionListResponse,
	SpaceSearchResponse,
	StreamEvent,
	SyncSkillsResponse,
	TranscriptResponse,
	UpdateSessionRequest,
	Workspace,
	WorkspaceFileContent,
	WorkspaceGitStatus,
	WorkspaceGitGraph,
	WorkspaceGitCommitDetail,
	WorkspaceGitDiff,
	WorkspaceGitMutationResult,
	WorkspaceGitCommitResult,
	JobResource,
	ListJobsResponse,
	JobEventResource,
	CreateJobRequest,
	UpdateJobRequest,
	ScheduledJobResource,
	ListScheduledJobsResponse,
	CreateScheduledJobRequest,
	UpdateScheduledJobRequest,
	InboxMessageResource,
	ListInboxMessagesResponse,
	InboxSummaryResponse,
	MediaResource,
	MediaListResponse,
	UsageSummaryResponse,
	UsageSeriesResponse,
	UsageEventsResponse
} from '#lib/generated/cometmind-api/index.js';
import { client } from '#lib/generated/cometmind-api/client.gen.js';
import { activeSpaceId } from '#lib/space-id.js';
import { createSSEParser } from '#lib/sse/parser.js';
import {
	buildJobExecutionPrompt as buildJobExecutionPromptImpl,
	type JobExecutionPromptInput
} from '#lib/features/jobs/build-job-execution-prompt.js';

export type {
	CompactMemoryPreviewResponse,
	MemoryCompactionResult,
	CreateHandoffRequest,
	CreateMemoryRequest,
	HandoffCard,
	SpaceSearchHit,
	SpaceSearchResponse,
	McpServerStatus,
	McpToolInfo,
	MemoryResource,
	RunStorageRetentionResponse,
	RunStorageBackupResponse
} from '#lib/generated/cometmind-api/index.js';

export type {
	SkillDetailResponse,
	SkillDraft,
	SkillDraftDetailResponse,
	JobResource,
	JobEventResource,
	CreateJobRequest,
	UpdateJobRequest,
	ScheduledJobResource,
	ListScheduledJobsResponse,
	CreateScheduledJobRequest,
	UpdateScheduledJobRequest,
	InboxMessageResource,
	ListInboxMessagesResponse,
	InboxSummaryResponse,
	MediaResource,
	UsageEventsResponse,
	UsageSeriesResponse,
	UsageSummaryResponse,
	Workspace
} from '#lib/generated/cometmind-api/index.js';

export type MemoryLifecycleSettings = {
	decay_half_life_days: number;
	forget_threshold: number;
	usage_boost_factor: number;
	max_usage_boost: number;
	max_memories: number;
	compaction_target_ratio: number;
	compaction_on_extract: boolean;
};

export type MemoryEmbeddingSettings = {
	provider_id: string;
	provider: string;
	model: string;
	base_url: string;
	api_key?: string;
};

export type MemorySettings = {
	enabled: boolean;
	auto_extract: boolean;
	auto_retrieve: boolean;
	max_retrieved: number;
	task_outcome_limit: number;
	similarity_threshold: number;
	extraction_model: string;
	lifecycle: MemoryLifecycleSettings;
	embedding: MemoryEmbeddingSettings;
};

const BASE_URL = 'http://127.0.0.1:7700';

client.setConfig({ baseUrl: BASE_URL });

export class QueuedTurnError extends Error {
	readonly id?: string;
	readonly status: string;

	constructor(id: string | undefined, status: string) {
		super('queued');
		this.name = 'QueuedTurnError';
		this.id = id;
		this.status = status;
	}
}

export class CometMindApiError extends Error {
	status: number;
	code: string;

	constructor(status: number, code: string, message: string) {
		super(message);
		this.name = 'CometMindApiError';
		this.status = status;
		this.code = code;
	}
}

export class UnexpectedStreamEndError extends Error {
	constructor() {
		super('The response stream ended before CometMind sent a done event.');
		this.name = 'UnexpectedStreamEndError';
	}
}

function parseErrorBody(raw: string): { code: string; message: string } {
	try {
		const parsed = JSON.parse(raw);
		return {
			code: parsed?.error?.code ?? parsed?.code ?? '',
			message: parsed?.error?.message ?? parsed?.message ?? raw
		};
	} catch {
		return { code: '', message: raw };
	}
}

function normalizeCometMindError(err: unknown): never {
	if (err instanceof CometMindApiError) throw err;
	if (err && typeof err === 'object') {
		const candidate = err as {
			status?: number;
			response?: { status?: number };
			error?:
				| { error?: { code?: string; message?: string }; code?: string; message?: string }
				| string;
			data?: { error?: { code?: string; message?: string }; code?: string; message?: string };
			message?: string;
		};
		const status = candidate.status ?? candidate.response?.status;
		const payload =
			typeof candidate.error === 'string' ? undefined : (candidate.error ?? candidate.data);
		const code = payload?.error?.code ?? payload?.code ?? '';
		const message = payload?.error?.message ?? payload?.message ?? candidate.message ?? '';
		if (status) throw new CometMindApiError(status, code, message || `HTTP ${status}`);
	}
	if (err instanceof Error) {
		const match = err.message.match(/^(\d+):\s*(.*)$/s);
		if (match) {
			const status = Number(match[1]);
			const parsed = parseErrorBody(match[2]);
			throw new CometMindApiError(status, parsed.code, parsed.message);
		}
	}
	throw err;
}

function withApiError<T>(promise: Promise<T>): Promise<T> {
	return promise.catch(normalizeCometMindError);
}

export function isSessionNotFoundError(err: unknown): boolean {
	return (
		err instanceof CometMindApiError && err.status === 404 && err.code === 'session_not_found'
	);
}

function skillQuery(workspacePath: string) {
	return workspacePath ? { workspace_path: workspacePath } : undefined;
}

function callApi<TInit extends object, TData>(
	send: (init: TInit & { throwOnError: true }) => Promise<{ data: TData }>,
	init: TInit
): Promise<TData> {
	return send({ ...init, throwOnError: true }).then(({ data }) => data);
}

export function ensureWorkspace(workspacePath: string): Promise<Workspace> {
	return callApi(createWorkspaceApi, { body: { workspace_path: workspacePath } });
}

export function listWorkspaces(): Promise<Workspace[]> {
	return listWorkspacesApi({ throwOnError: true }).then(({ data }) => data.workspaces);
}

export async function deleteWorkspace(workspacePath: string): Promise<void> {
	await deleteWorkspaceApi({
		query: { workspace_path: workspacePath },
		throwOnError: true
	});
}

export function pruneWorkspaces(): Promise<{ pruned: number }> {
	return pruneWorkspacesApi({ throwOnError: true }).then(({ data }) => data);
}

export function runStorageRetention(): Promise<RunStorageRetentionResponse> {
	return runStorageRetentionApi({ throwOnError: true }).then(({ data }) => data);
}

export function apiErrorMessage(error: unknown, fallback: string): string {
	if (error instanceof Error && error.message) return error.message;
	if (typeof error === 'string' && error.trim()) return error;
	if (error && typeof error === 'object' && 'error_hint' in error) {
		const hint = error.error_hint;
		if (typeof hint === 'string' && hint.trim()) return hint;
	}
	if (error && typeof error === 'object' && 'error' in error) {
		const detail = error.error;
		if (typeof detail === 'string' && detail.trim()) return detail;
		if (
			detail &&
			typeof detail === 'object' &&
			'message' in detail &&
			typeof detail.message === 'string' &&
			detail.message.trim()
		) {
			return detail.message;
		}
	}
	return fallback;
}

export async function runStorageBackup(): Promise<RunStorageBackupResponse> {
	try {
		const { data } = await runStorageBackupApi({ throwOnError: true });
		return data;
	} catch (error) {
		throw new Error(apiErrorMessage(error, 'Backup failed'));
	}
}

export interface WorkspaceFiles {
	files: string[];
	truncated: boolean;
}

export function listWorkspaceFiles(
	workspacePath: string,
	query = '',
	limit = 50,
	options?: { index?: boolean }
): Promise<WorkspaceFiles> {
	return listWorkspaceFilesApi({
		query: {
			workspace_path: workspacePath,
			q: query,
			limit,
			...(options?.index ? { index: true } : {})
		},
		throwOnError: true
	}).then(({ data }) => ({ files: data.files ?? [], truncated: Boolean(data.truncated) }));
}

export interface WorkspaceContentMatch {
	path: string;
	line: number;
	column: number;
	preview: string;
}

export function searchWikiContent(
	query: string,
	limit = 100
): Promise<{ matches: WorkspaceContentMatch[]; truncated: boolean }> {
	return searchWikiFilesApi({
		query: { q: query, limit },
		throwOnError: true
	}).then(({ data }) => ({
		matches: (data.matches ?? []).map((match) => ({
			path: match.path,
			line: match.line,
			column: match.column,
			preview: match.preview
		})),
		truncated: Boolean(data.truncated)
	}));
}

export function searchWorkspaceContent(
	workspacePath: string,
	query: string,
	limit = 100
): Promise<{ matches: WorkspaceContentMatch[]; truncated: boolean }> {
	return searchWorkspaceFilesApi({
		query: { workspace_path: workspacePath, q: query, limit },
		throwOnError: true
	}).then(({ data }) => ({
		matches: (data.matches ?? []).map((match) => ({
			path: match.path,
			line: match.line,
			column: match.column,
			preview: match.preview
		})),
		truncated: Boolean(data.truncated)
	}));
}

export function listWorkspaceFileChildren(
	workspacePath: string,
	directory = '',
	limit = 50
): Promise<WorkspaceFiles> {
	return listWorkspaceFileChildrenApi({
		query: { workspace_path: workspacePath, directory, limit },
		throwOnError: true
	}).then(({ data }) => ({ files: data.files ?? [], truncated: Boolean(data.truncated) }));
}

export type GitScope = 'working' | 'staged' | 'all';

export type {
	WorkspaceGitStatus,
	WorkspaceGitGraph,
	WorkspaceGitDiff,
	WorkspaceGitMutationResult,
	WorkspaceGitCommitResult
};

export function getWorkspaceGitStatus(
	workspacePath: string,
	scope: GitScope = 'working'
): Promise<WorkspaceGitStatus> {
	return getWorkspaceGitStatusApi({
		query: { workspace_path: workspacePath, scope },
		throwOnError: true
	}).then(({ data }) => data);
}

export function getWorkspaceGitCommitDetail(
	workspacePath: string,
	sha: string
): Promise<WorkspaceGitCommitDetail> {
	return getWorkspaceGitCommitDetailApi({
		query: { workspace_path: workspacePath, sha },
		throwOnError: true
	}).then(({ data }) => data);
}

export function getWorkspaceGitGraph(
	workspacePath: string,
	page: { limit?: number; offset?: number } = {}
): Promise<WorkspaceGitGraph> {
	return getWorkspaceGitGraphApi({
		query: {
			workspace_path: workspacePath,
			limit: page.limit,
			offset: page.offset
		},
		throwOnError: true
	}).then(({ data }) => data);
}

export function checkoutWorkspaceGit(
	workspacePath: string,
	ref: string
): Promise<WorkspaceGitMutationResult> {
	return callApi(checkoutWorkspaceGitApi, { body: { workspace_path: workspacePath, ref } });
}

export function fetchWorkspaceGit(workspacePath: string): Promise<WorkspaceGitMutationResult> {
	return callApi(fetchWorkspaceGitApi, { body: { workspace_path: workspacePath } });
}

export async function listWorkspaceGitRemotes(workspacePath: string): Promise<string[]> {
	const { data } = await listWorkspaceGitRemotesApi({
		query: { workspace_path: workspacePath },
		throwOnError: true
	});
	return data.remotes;
}

export function pushWorkspaceGit(
	workspacePath: string,
	options: { remote?: string; branch?: string } = {}
): Promise<WorkspaceGitMutationResult> {
	return callApi(pushWorkspaceGitApi, {
		body: {
			workspace_path: workspacePath,
			remote: options.remote,
			branch: options.branch
		}
	});
}

export function pushWorkspaceGitTags(
	workspacePath: string,
	options: { remote?: string; tag?: string } = {}
): Promise<WorkspaceGitMutationResult> {
	return callApi(pushWorkspaceGitTagsApi, {
		body: {
			workspace_path: workspacePath,
			remote: options.remote,
			tag: options.tag
		}
	});
}

export function createWorkspaceGitBranch(
	workspacePath: string,
	name: string,
	startPoint?: string
): Promise<WorkspaceGitMutationResult> {
	return callApi(createWorkspaceGitBranchApi, {
		body: {
			workspace_path: workspacePath,
			name,
			start_point: startPoint
		}
	});
}

export function renameWorkspaceGitBranch(
	workspacePath: string,
	name: string,
	newName: string
): Promise<WorkspaceGitMutationResult> {
	return callApi(renameWorkspaceGitBranchApi, {
		body: {
			workspace_path: workspacePath,
			name,
			new_name: newName
		}
	});
}

export function deleteWorkspaceGitBranch(
	workspacePath: string,
	name: string
): Promise<WorkspaceGitMutationResult> {
	return callApi(deleteWorkspaceGitBranchApi, { body: { workspace_path: workspacePath, name } });
}

export function createWorkspaceGitTag(
	workspacePath: string,
	name: string,
	sha?: string,
	message?: string
): Promise<WorkspaceGitMutationResult> {
	return callApi(createWorkspaceGitTagApi, {
		body: {
			workspace_path: workspacePath,
			name,
			sha,
			message: message?.trim() || undefined
		}
	});
}

export function renameWorkspaceGitTag(
	workspacePath: string,
	name: string,
	newName: string
): Promise<WorkspaceGitMutationResult> {
	return callApi(renameWorkspaceGitTagApi, {
		body: {
			workspace_path: workspacePath,
			name,
			new_name: newName
		}
	});
}

export function deleteWorkspaceGitTag(
	workspacePath: string,
	name: string
): Promise<WorkspaceGitMutationResult> {
	return callApi(deleteWorkspaceGitTagApi, { body: { workspace_path: workspacePath, name } });
}

export function getWorkspaceGitDiff(
	workspacePath: string,
	path: string,
	scope: GitScope = 'working',
	sha?: string
): Promise<WorkspaceGitDiff> {
	return getWorkspaceGitDiffApi({
		query: { workspace_path: workspacePath, path, scope, sha },
		throwOnError: true
	}).then(({ data }) => data);
}

export function stageWorkspaceGitPaths(
	workspacePath: string,
	paths: string[]
): Promise<WorkspaceGitMutationResult> {
	return callApi(stageWorkspaceGitPathsApi, { body: { workspace_path: workspacePath, paths } });
}

export function unstageWorkspaceGitPaths(
	workspacePath: string,
	paths: string[]
): Promise<WorkspaceGitMutationResult> {
	return callApi(unstageWorkspaceGitPathsApi, { body: { workspace_path: workspacePath, paths } });
}

export function discardWorkspaceGitPaths(
	workspacePath: string,
	paths: string[]
): Promise<WorkspaceGitMutationResult> {
	return callApi(discardWorkspaceGitPathsApi, { body: { workspace_path: workspacePath, paths } });
}

export function commitWorkspaceGit(
	workspacePath: string,
	message: string
): Promise<WorkspaceGitCommitResult> {
	return callApi(commitWorkspaceGitApi, { body: { workspace_path: workspacePath, message } });
}

export function readWorkspaceFileContent(
	workspacePath: string,
	path: string
): Promise<WorkspaceFileContent> {
	return readWorkspaceFileContentApi({
		query: { workspace_path: workspacePath, path },
		throwOnError: true
	}).then(({ data }) => data);
}

export async function writeWorkspaceFileContent(
	workspacePath: string,
	path: string,
	content: string
): Promise<void> {
	await writeWorkspaceFileContentApi({
		body: { workspace_path: workspacePath, path, content },
		throwOnError: true
	});
}

export function listWikiFiles(query = '', limit = 50): Promise<WorkspaceFiles> {
	return listWikiFilesApi({
		query: { q: query, limit },
		throwOnError: true
	}).then(({ data }) => ({ files: data.files ?? [], truncated: Boolean(data.truncated) }));
}

export function listWikiFileChildren(directory = '', limit = 50): Promise<WorkspaceFiles> {
	return listWikiFileChildrenApi({
		query: { directory, limit },
		throwOnError: true
	}).then(({ data }) => ({ files: data.files ?? [], truncated: Boolean(data.truncated) }));
}

export function listWikiFileBacklinks(path: string): Promise<string[]> {
	return listWikiFileBacklinksApi({
		query: { path },
		throwOnError: true
	}).then(({ data }) => data.backlinks ?? []);
}

export function readWikiFileContent(path: string): Promise<WorkspaceFileContent> {
	return readWikiFileContentApi({
		query: { path },
		throwOnError: true
	}).then(({ data }) => data as WorkspaceFileContent);
}

export async function writeWikiFileContent(path: string, content: string): Promise<void> {
	await writeWikiFileContentApi({
		body: { path, content },
		throwOnError: true
	});
}

export function forkSession(sessionId: string, workspacePath: string): Promise<Session> {
	return callApi(forkSessionApi, {
		path: { id: sessionId },
		body: { workspace_path: workspacePath }
	});
}

export async function clearSession(sessionId: string): Promise<void> {
	await clearSessionApi({
		path: { id: sessionId },
		throwOnError: true
	});
}

export function compactSessionContext(sessionId: string): Promise<ContextCompactionResult> {
	return withApiError(
		compactSessionContextApi({
			path: { id: sessionId },
			throwOnError: true
		}).then(({ data }) => data)
	);
}

export interface CstackPackStatus {
	installed_version: string;
	remote_version: string;
	update_available: boolean;
	source: 'bundled' | 'remote' | '';
	bundled_version: string;
	bundled_commit: string;
	bundled_date: string;
	last_fetch_at: string;
	last_fetch_error: string;
	kept_edits: string[];
	last_install_error: string;
}

export function getCstackPack(check = false): Promise<CstackPackStatus> {
	const query = check ? '?check=1' : '';
	return fetch(`${BASE_URL}/api/v1/cstack/pack${query}`).then(async (response) => {
		if (!response.ok) throw new Error('Failed to load cstack pack status');
		return (await response.json()) as CstackPackStatus;
	});
}

export function updateCstackPack(): Promise<CstackPackStatus> {
	return fetch(`${BASE_URL}/api/v1/cstack/pack`, { method: 'POST' }).then(async (response) => {
		if (!response.ok) throw new Error('Failed to update cstack pack');
		return (await response.json()) as CstackPackStatus;
	});
}

export function listArchivedSkills(): Promise<Skill[]> {
	return fetch(`${BASE_URL}/api/v1/skill-archive`).then(async (response) => {
		if (!response.ok) throw new Error('Failed to list archived skills');
		const body = (await response.json()) as { skills?: Skill[] };
		return body.skills ?? [];
	});
}

export function getArchivedSkill(name: string): Promise<SkillDetailResponse> {
	return fetch(`${BASE_URL}/api/v1/skill-archive/${encodeURIComponent(name)}`).then(
		async (response) => {
			if (!response.ok) throw new Error('Failed to load archived skill');
			return (await response.json()) as SkillDetailResponse;
		}
	);
}

export function pinSkill(name: string, pinned: boolean): Promise<void> {
	return fetch(`${BASE_URL}/api/v1/skills/${encodeURIComponent(name)}/pin`, {
		method: pinned ? 'POST' : 'DELETE'
	}).then((response) => {
		if (!response.ok) throw new Error('Failed to update skill pin');
	});
}

export function restoreArchivedSkill(name: string): Promise<void> {
	return fetch(`${BASE_URL}/api/v1/skills/${encodeURIComponent(name)}/restore`, {
		method: 'POST'
	}).then((response) => {
		if (!response.ok) throw new Error('Failed to restore skill');
	});
}

export function listSkills(workspacePath = ''): Promise<ListSkillsResponse> {
	return listSkillsApi({
		query: skillQuery(workspacePath),
		throwOnError: true
	}).then(({ data }) => data);
}

export function getSkill(name: string, workspacePath = ''): Promise<SkillDetailResponse> {
	return getSkillApi({
		path: { name },
		query: skillQuery(workspacePath),
		throwOnError: true
	}).then(({ data }) => data);
}

export function updateSkill(
	name: string,
	content: string,
	workspacePath = ''
): Promise<SkillDetailResponse> {
	return callApi(updateSkillApi, {
		path: { name },
		query: skillQuery(workspacePath),
		body: { content }
	});
}

export function listSkillDrafts(): Promise<SkillDraft[]> {
	return listSkillDraftsApi({ throwOnError: true }).then(({ data }) => data.drafts ?? []);
}

export function getSkillDraft(name: string): Promise<SkillDraftDetailResponse> {
	return getSkillDraftApi({ path: { name }, throwOnError: true }).then(({ data }) => data);
}

export function updateSkillDraft(name: string, content: string): Promise<SkillDraftDetailResponse> {
	return callApi(updateSkillDraftApi, { path: { name }, body: { content } });
}

export function promoteSkillDraft(name: string): Promise<void> {
	return promoteSkillDraftApi({ path: { name }, throwOnError: true }).then(() => undefined);
}

export function rejectSkillDraft(name: string): Promise<void> {
	return rejectSkillDraftApi({ path: { name }, throwOnError: true }).then(() => undefined);
}

export function syncSkills(workspacePath = ''): Promise<SyncSkillsResponse> {
	return syncSkillsApi({
		query: skillQuery(workspacePath),
		throwOnError: true
	}).then(({ data }) => data);
}

export async function listMcpServers(): Promise<McpServerStatus[]> {
	const { data } = await listMcpServersApi({ throwOnError: true });
	return data.servers ?? [];
}

export async function listMcpTools(): Promise<McpToolInfo[]> {
	const { data } = await listMcpToolsApi({ throwOnError: true });
	return data.tools ?? [];
}

export async function reconnectMcpServer(serverId: string): Promise<void> {
	try {
		await reconnectMcpServerApi({
			path: { id: serverId },
			throwOnError: true
		});
	} catch (error) {
		throw new Error(apiErrorMessage(error, 'Reconnect failed'));
	}
}

export async function testMcpServer(serverId: string): Promise<McpTestResult> {
	const { data, error } = await testMcpServerApi({
		path: { id: serverId },
		throwOnError: false
	});
	if (data) return data;
	if (error && typeof error === 'object' && 'ok' in error && 'tool_count' in error) {
		return error as McpTestResult;
	}
	throw new Error(apiErrorMessage(error, 'Test failed'));
}

export async function startMcpOAuth(serverId: string): Promise<McpReconnectResponse> {
	try {
		const { data } = await startMcpOAuthApi({
			path: { id: serverId },
			throwOnError: true
		});
		return data ?? { ok: true, connected: true };
	} catch (error) {
		throw new Error(apiErrorMessage(error, 'OAuth connect failed'));
	}
}

export async function deleteSkill(name: string, workspacePath = ''): Promise<void> {
	await deleteSkillApi({
		path: { name },
		query: skillQuery(workspacePath),
		throwOnError: true
	});
}

function inSpace<T extends { persona_id?: string }>(input: T) {
	return { ...input, persona_id: input.persona_id ?? activeSpaceId() };
}

export function createSession(req: CreateSessionRequest): Promise<Session> {
	return callApi(createSessionApi, { body: inSpace(req) });
}

export function listAllSessions(personaId = activeSpaceId()): Promise<SessionListResponse> {
	return listSessionsApi({
		query: { all: true, persona_id: personaId },
		throwOnError: true
	}).then(({ data }) => data);
}

export function searchSpace(query: {
	q: string;
	persona_id?: string;
	from_session_id?: string;
}): Promise<SpaceSearchResponse> {
	return callApi(searchSpaceApi, { query: inSpace(query) });
}

export function createHandoff(id: string, body: CreateHandoffRequest): Promise<HandoffCard> {
	return callApi(createHandoffApi, { path: { id }, body });
}

export function lookupModelCatalog(input: {
	method: string;
	providerId?: string;
	modelIds: string[];
}): Promise<
	Array<{
		model_id: string;
		context: number;
		output: number;
		limit_source: 'catalog' | 'fallback';
		vision: boolean;
		vision_known: boolean;
		input_modalities: Array<'text' | 'image' | 'video' | 'audio' | 'pdf'>;
	}>
> {
	return lookupModelCatalogApi({
		body: {
			method: input.method,
			provider_id: input.providerId,
			model_ids: input.modelIds
		},
		throwOnError: true
	}).then(({ data }) => data.models ?? []);
}

export function getSession(id: string): Promise<Session> {
	return withApiError(
		getSessionApi({
			path: { id },
			throwOnError: true
		}).then(({ data }) => data)
	);
}

export function updateSession(id: string, req: UpdateSessionRequest): Promise<Session> {
	return callApi(patchSessionApi, { path: { id }, body: req });
}

export function listChildSessions(id: string): Promise<SessionListResponse> {
	return withApiError(
		listChildSessionsApi({
			path: { id },
			throwOnError: true
		}).then(({ data }) => data)
	);
}

export type GetSessionMessagesOptions = {
	limit?: number;
	before?: string;
};

export function getSessionMessages(
	id: string,
	options: GetSessionMessagesOptions = {}
): Promise<TranscriptResponse> {
	const query: { limit?: number; before?: string } = {};
	if (options.limit != null) query.limit = options.limit;
	if (options.before) query.before = options.before;
	return withApiError(
		getSessionMessagesApi({
			path: { id },
			query: Object.keys(query).length ? query : undefined,
			throwOnError: true
		}).then(({ data }) => data)
	);
}

export async function deleteSession(id: string): Promise<void> {
	await deleteSessionApi({
		path: { id },
		throwOnError: true
	});
}

export function answerQuestion(
	sessionId: string,
	questionId: string,
	answers: { selected?: string[]; other?: string }[]
): Promise<void> {
	return fetch(
		`${BASE_URL}/api/v1/sessions/${encodeURIComponent(sessionId)}/questions/${encodeURIComponent(questionId)}/answer`,
		{
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ answers: answers ?? [] })
		}
	).then(async (res) => {
		if (!res.ok) throw new Error(await res.text());
	});
}

export function abortSession(id: string): Promise<{ status: string }> {
	return abortSessionApi({
		path: { id },
		throwOnError: true
	}).then(({ data }) => data);
}

export async function enqueueSessionPrompt(
	id: string,
	req: PostMessageRequest
): Promise<{ id?: string; status: string }> {
	const res = await fetch(`${BASE_URL}/api/v1/sessions/${encodeURIComponent(id)}/queue`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(req)
	});
	if (!res.ok) throw new Error(await res.text());
	return res.json() as Promise<{ id?: string; status: string }>;
}

export async function deleteQueuedPrompt(id: string, itemId: string): Promise<void> {
	const res = await fetch(
		`${BASE_URL}/api/v1/sessions/${encodeURIComponent(id)}/queue/${encodeURIComponent(itemId)}`,
		{ method: 'DELETE' }
	);
	if (res.status === 404) return;
	if (!res.ok) throw new Error(await res.text());
}

export async function* streamMessage(
	id: string,
	req: PostMessageRequest,
	signal?: AbortSignal
): AsyncGenerator<StreamEvent, void, unknown> {
	yield* streamSse(`/api/v1/sessions/${id}/messages`, req, signal);
}

export async function* streamSessionEvents(
	id: string,
	signal?: AbortSignal
): AsyncGenerator<StreamEvent, void, unknown> {
	const res = await fetch(`${BASE_URL}/api/v1/sessions/${encodeURIComponent(id)}/events`, {
		method: 'GET',
		headers: { Accept: 'text/event-stream' },
		cache: 'no-store',
		signal
	});
	yield* readTurnStream(res, signal);
}

export async function* streamRuntimeEvents(
	signal?: AbortSignal
): AsyncGenerator<StreamEvent, void, unknown> {
	const res = await fetch(`${BASE_URL}/api/v1/events`, {
		method: 'GET',
		headers: { Accept: 'text/event-stream' },
		cache: 'no-store',
		signal
	});
	if (!res.ok || !res.body) {
		throw new CometMindApiError(res.status, 'event_stream_failed', res.statusText);
	}

	const reader = res.body.getReader();
	const decoder = new TextDecoder();
	const parser = createSSEParser();
	try {
		while (true) {
			if (signal?.aborted) return;
			const { done, value } = await reader.read();
			if (done) break;
			for (const result of parser.feed(decoder.decode(value, { stream: true }))) {
				if (result && result !== 'done') yield result;
			}
		}
		for (const result of parser.flush()) {
			if (result && result !== 'done') yield result;
		}
	} finally {
		reader.releaseLock();
	}
}

export function startRuntimeEventStream(
	onEvent: (event: StreamEvent) => void,
	onReconnect?: () => unknown | Promise<unknown>
): () => void {
	const controller = new AbortController();
	let stopped = false;

	const run = async () => {
		while (!stopped) {
			try {
				await onReconnect?.();
			} catch {
				/* ignore */
			}
			if (stopped) return;
			try {
				for await (const event of streamRuntimeEvents(controller.signal)) {
					if (stopped) return;
					onEvent(event);
				}
				if (!stopped) {
					await new Promise((resolve) => setTimeout(resolve, 1000));
				}
			} catch {
				if (stopped) return;
				await new Promise((resolve) => setTimeout(resolve, 1000));
			}
		}
	};

	void run();
	return () => {
		stopped = true;
		controller.abort();
	};
}

async function* streamSse(
	path: string,
	body: unknown,
	signal?: AbortSignal
): AsyncGenerator<StreamEvent, void, unknown> {
	const res = await fetch(`${BASE_URL}${path}`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(body),
		signal
	});
	yield* readTurnStream(res, signal);
}

function queuedJSONResponse(res: Response): boolean {
	if (res.status !== 200) return false;
	return (res.headers.get('content-type') ?? '').includes('application/json');
}

async function queuedTurnError(res: Response): Promise<QueuedTurnError> {
	const text = await res.text();
	let id: string | undefined;
	let status = 'queued';
	try {
		const body = JSON.parse(text) as { id?: string; status?: string };
		id = body.id;
		if (body.status) status = body.status;
	} catch {
		/* A queue admission without JSON is still not a turn stream. */
	}
	return new QueuedTurnError(id, status);
}

async function* readTurnStream(
	res: Response,
	signal?: AbortSignal
): AsyncGenerator<StreamEvent, void, unknown> {
	if (res.status === 202 || queuedJSONResponse(res)) {
		throw await queuedTurnError(res);
	}
	if (!res.ok || !res.body) {
		const text = await res.text();
		const parsed = parseErrorBody(text || res.statusText);
		throw new CometMindApiError(res.status, parsed.code, parsed.message);
	}

	const reader = res.body.getReader();
	const decoder = new TextDecoder();
	const parser = createSSEParser();
	let receivedDone = false;

	const finishStream = async () => {
		try {
			await reader.cancel();
		} catch {
			/* ignore */
		}
	};

	try {
		while (true) {
			if (signal?.aborted) {
				throw new DOMException('The response stream was aborted.', 'AbortError');
			}
			const { done, value } = await reader.read();
			if (done) break;
			const chunk = decoder.decode(value, { stream: true });
			for (const result of parser.feed(chunk)) {
				if (result === 'done') {
					receivedDone = true;
					await finishStream();
					return;
				}
				if (result) {
					yield result;
					if (result.type === 'done') {
						receivedDone = true;
						await finishStream();
						return;
					}
				}
			}
		}

		for (const result of parser.flush()) {
			if (result === 'done') {
				receivedDone = true;
				await finishStream();
				return;
			}
			if (result) {
				yield result;
				if (result.type === 'done') {
					receivedDone = true;
					await finishStream();
					return;
				}
			}
		}

		if (!receivedDone && !signal?.aborted) {
			throw new UnexpectedStreamEndError();
		}
	} finally {
		reader.releaseLock();
	}
}

export function listMemories(personaId = activeSpaceId()): Promise<ListMemoriesResponse> {
	return callApi(listMemoriesApi, { query: { persona_id: personaId } });
}

export function createMemory(
	body: CreateMemoryRequest,
	personaId = activeSpaceId()
): Promise<MemoryResource> {
	return callApi(createMemoryApi, { body: { ...inSpace(body), persona_id: personaId } });
}

export function deleteMemory(id: string, personaId = activeSpaceId()): Promise<void> {
	return deleteMemoryApi({
		path: { id },
		query: { persona_id: personaId },
		throwOnError: true
	}).then(() => undefined);
}

export function searchMemories(
	query: string,
	limit = 10,
	personaId = activeSpaceId()
): Promise<ListMemoriesResponse> {
	return callApi(searchMemoriesApi, { body: { query, limit, persona_id: personaId } });
}

export function defaultMemorySettings(): MemorySettings {
	return {
		enabled: true,
		auto_extract: true,
		auto_retrieve: true,
		max_retrieved: 5,
		task_outcome_limit: 3,
		similarity_threshold: 0.5,
		extraction_model: '',
		lifecycle: {
			decay_half_life_days: 30,
			forget_threshold: 0.1,
			usage_boost_factor: 0.15,
			max_usage_boost: 2,
			max_memories: 500,
			compaction_target_ratio: 0.8,
			compaction_on_extract: true
		},
		embedding: {
			provider_id: '',
			provider: '',
			model: '',
			base_url: '',
			api_key: ''
		}
	};
}

function resolveMemorySettings(raw: MemorySettingsWire): MemorySettings {
	const def = defaultMemorySettings();
	const lifecycle = raw.lifecycle ?? {};
	const embedding = raw.embedding ?? {};
	return {
		enabled: raw.enabled ?? def.enabled,
		auto_extract: raw.auto_extract ?? def.auto_extract,
		auto_retrieve: raw.auto_retrieve ?? def.auto_retrieve,
		max_retrieved: raw.max_retrieved ?? def.max_retrieved,
		task_outcome_limit: raw.task_outcome_limit ?? def.task_outcome_limit,
		similarity_threshold: raw.similarity_threshold ?? def.similarity_threshold,
		extraction_model: raw.extraction_model ?? def.extraction_model,
		lifecycle: {
			decay_half_life_days:
				lifecycle.decay_half_life_days ?? def.lifecycle.decay_half_life_days,
			forget_threshold: lifecycle.forget_threshold ?? def.lifecycle.forget_threshold,
			usage_boost_factor: lifecycle.usage_boost_factor ?? def.lifecycle.usage_boost_factor,
			max_usage_boost: lifecycle.max_usage_boost ?? def.lifecycle.max_usage_boost,
			max_memories: lifecycle.max_memories ?? def.lifecycle.max_memories,
			compaction_target_ratio:
				lifecycle.compaction_target_ratio ?? def.lifecycle.compaction_target_ratio,
			compaction_on_extract:
				lifecycle.compaction_on_extract ?? def.lifecycle.compaction_on_extract
		},
		embedding: {
			provider_id: embedding.provider_id ?? def.embedding.provider_id,
			provider: embedding.provider ?? def.embedding.provider,
			model: embedding.model ?? def.embedding.model,
			base_url: embedding.base_url ?? def.embedding.base_url,
			api_key: embedding.api_key ?? def.embedding.api_key
		}
	};
}

export function getMemorySettings(): Promise<MemorySettings> {
	return getMemorySettingsApi({ throwOnError: true }).then(({ data }) =>
		resolveMemorySettings(data)
	);
}

export function putMemorySettings(settings: MemorySettings): Promise<MemorySettings> {
	return withApiError(
		putMemorySettingsApi({
			body: settings,
			throwOnError: true
		}).then(({ data }) => resolveMemorySettings(data))
	);
}

export interface MemoryReembedPreview {
	active_count: number;
	needs_migration: number;
	current_model: string;
	requested_model: string;
	migration_needed: boolean;
}

export interface MemoryReembedJob {
	id?: string;
	status?: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled' | string;
	from_model?: string;
	to_provider?: string;
	to_model?: string;
	to_base_url?: string;
	total?: number;
	completed?: number;
	cursor_id?: string;
	error?: string;
	created_at?: number;
	updated_at?: number;
}

async function memoryJSON<T>(path: string, init?: RequestInit): Promise<T> {
	const res = await fetch(`${BASE_URL}${path}`, {
		headers: { 'Content-Type': 'application/json' },
		...init
	});
	if (!res.ok) {
		const text = await res.text();
		const parsed = parseErrorBody(text || res.statusText);
		throw new CometMindApiError(res.status, parsed.code, parsed.message);
	}
	return res.json();
}

export function previewMemoryReembed(
	embedding: MemorySettings['embedding']
): Promise<MemoryReembedPreview> {
	return memoryJSON('/api/v1/memories/reembed-preview', {
		method: 'POST',
		body: JSON.stringify(embedding)
	});
}

export function getMemoryReembedJob(): Promise<MemoryReembedJob> {
	return memoryJSON('/api/v1/memories/reembed-jobs');
}

export function startMemoryReembed(
	embedding: MemorySettings['embedding'],
	force = false
): Promise<MemoryReembedJob> {
	return memoryJSON('/api/v1/memories/reembed-jobs', {
		method: 'POST',
		body: JSON.stringify({ embedding, force })
	});
}

export function cancelMemoryReembed(): Promise<MemoryReembedJob> {
	return memoryJSON('/api/v1/memories/reembed-jobs/current/cancellation', {
		method: 'POST'
	});
}

export function compactMemory(): Promise<MemoryCompactionResult> {
	return compactMemoryApi({ throwOnError: true }).then(({ data }) => data);
}

export function compactMemoryPreview(): Promise<CompactMemoryPreviewResponse> {
	return compactMemoryPreviewApi({ throwOnError: true }).then(({ data }) => data);
}

export type JobListQuery = NonNullable<ListJobsData['query']>;

export function listJobs(query: JobListQuery = {}): Promise<ListJobsResponse> {
	return callApi(listJobsApi, { query: inSpace(query) });
}

export function createJob(body: CreateJobRequest): Promise<JobResource> {
	return callApi(createJobApi, { body: inSpace(body) });
}

export function getJob(id: string): Promise<JobResource> {
	return getJobApi({ path: { id }, throwOnError: true }).then(({ data }) => data);
}

export function updateJob(id: string, body: UpdateJobRequest): Promise<JobResource> {
	return callApi(updateJobApi, { path: { id }, body });
}

export function deleteJob(id: string): Promise<void> {
	return deleteJobApi({ path: { id }, throwOnError: true }).then(() => undefined);
}

export function archiveJob(id: string): Promise<JobResource> {
	return archiveJobApi({ path: { id }, throwOnError: true }).then(({ data }) => data);
}

export function unarchiveJob(id: string): Promise<JobResource> {
	return unarchiveJobApi({ path: { id }, throwOnError: true }).then(({ data }) => data);
}

export function unblockJob(id: string): Promise<JobResource> {
	return unblockJobApi({ path: { id }, throwOnError: true }).then(({ data }) => data);
}

export function claimJob(id: string, sessionId: string): Promise<JobResource> {
	return callApi(claimJobApi, { path: { id }, body: { session_id: sessionId } });
}

export function listJobEvents(id: string): Promise<{ events: JobEventResource[] }> {
	return listJobEventsApi({ path: { id }, throwOnError: true }).then(({ data }) => data);
}

export function buildJobExecutionPrompt(
	job: JobExecutionPromptInput,
	sessionWorkspace?: string
): string {
	return buildJobExecutionPromptImpl(job, sessionWorkspace);
}

export function listScheduledJobs(personaId = activeSpaceId()): Promise<ListScheduledJobsResponse> {
	return callApi(listScheduledJobsApi, { query: { persona_id: personaId } });
}

export function createScheduledJob(body: CreateScheduledJobRequest): Promise<ScheduledJobResource> {
	return callApi(createScheduledJobApi, { body: inSpace(body) });
}

export function updateScheduledJob(
	id: string,
	body: UpdateScheduledJobRequest
): Promise<ScheduledJobResource> {
	return callApi(updateScheduledJobApi, { path: { id }, body });
}

export function runScheduledJobNow(id: string): Promise<ScheduledJobResource> {
	return runScheduledJobNowApi({ path: { id }, throwOnError: true }).then(({ data }) => data);
}

export function deleteScheduledJob(id: string): Promise<void> {
	return deleteScheduledJobApi({ path: { id }, throwOnError: true }).then(() => undefined);
}

export function listInboxMessages(
	status: 'open' | 'archived' = 'open'
): Promise<ListInboxMessagesResponse> {
	return listInboxMessagesApi({ query: { status }, throwOnError: true }).then(({ data }) => data);
}

export function getInboxSummary(): Promise<InboxSummaryResponse> {
	return getInboxSummaryApi({ throwOnError: true }).then(({ data }) => data);
}

export function replyInboxMessage(id: string, content: string): Promise<InboxMessageResource> {
	return callApi(replyInboxMessageApi, { path: { id }, body: { content } });
}

export function dismissInboxMessage(id: string): Promise<InboxMessageResource> {
	return dismissInboxMessageApi({ path: { id }, throwOnError: true }).then(({ data }) => data);
}

export function mediaContentURL(mediaId: string, personaId = activeSpaceId()): string {
	return `${BASE_URL}/api/v1/media/${encodeURIComponent(mediaId)}/content?persona_id=${encodeURIComponent(personaId)}`;
}

export async function listMedia(query: ListMediaData['query'] = {}): Promise<MediaListResponse> {
	const scoped = inSpace(query);
	const { items } = await callApi(listMediaApi, { query: scoped });
	return {
		items: items.map((item) => ({ ...item, url: mediaContentURL(item.id, scoped.persona_id) }))
	};
}

export function deleteMedia(id: string, personaId = activeSpaceId()): Promise<MediaResource> {
	return callApi(deleteMediaApi, { path: { id }, query: { persona_id: personaId } });
}

export function getUsageSummary(
	query: {
		from?: number;
		to?: number;
		workspace_id?: string;
	} = {}
): Promise<UsageSummaryResponse> {
	return getUsageSummaryApi({ query, throwOnError: true }).then(({ data }) => data);
}

export function getUsageSeries(
	query: {
		from?: number;
		to?: number;
		workspace_id?: string;
		group_by?: 'model' | 'kind';
		tz_offset_min?: number;
	} = {}
): Promise<UsageSeriesResponse> {
	return getUsageSeriesApi({ query, throwOnError: true }).then(({ data }) => data);
}

export function listUsageEvents(
	query: {
		from?: number;
		to?: number;
		workspace_id?: string;
		limit?: number;
		offset?: number;
	} = {}
): Promise<UsageEventsResponse> {
	return listUsageEventsApi({ query, throwOnError: true }).then(({ data }) => data);
}
