<script lang="ts">
	import ProviderSignInDialog from '#lib/components/ProviderSignInDialog.svelte';
	import '../app.css';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import AssistantMarkdownProse from '#lib/components/AssistantMarkdownProse.svelte';
	import AppShell from '#lib/features/shell/components/AppShell.svelte';
	import MiniShell from '#lib/features/shell/components/MiniShell.svelte';
	import { connectionState } from '#lib/stores/runtime.svelte.js';
	import { settingsStore, readHasDismissedSetupWizardSync } from '#lib/stores/settings.svelte.js';
	import { sessionStore } from '#lib/stores/session.svelte.js';
	import { foreground } from '#lib/stores/foreground.svelte.js';
	import { noteSpacePhase, noteSpaceRun, switchSpace } from '#lib/actions/switch-space.js';
	import { shellStore } from '#lib/stores/shell.svelte.js';
	import type { ProviderSettings } from '#lib/types.js';
	import { heroComposerCssVars } from '#lib/hero-composer-appearance.js';
	import {
		ensureWorkspace,
		getSession,
		listAllSessions,
		startRuntimeEventStream
	} from '#lib/client/cometmind.js';
	import { memoryToastStore } from '#lib/stores/memory-toasts.svelte.js';
	import { inboxStore } from '#lib/stores/inbox.svelte.js';
	import { skillDraftsStore } from '#lib/stores/skill-drafts.svelte.js';
	import { skillUpdatesStore } from '#lib/stores/skill-updates.svelte.js';
	import { startJobNotificationPoller } from '#lib/features/jobs/job-notifications.js';
	import {
		notifyBackgroundRunFinished,
		notifyConnectionChange,
		notifyJobActivity,
		notifyNewInboxMessage,
		notifySkillMerged,
		notifySkillReview,
		notifySkillsDeleted,
		notifyWikiReview,
		startSkillDraftToastWatch
	} from '#lib/notifications/activity-toasts.js';
	import { startStorageRetentionSync } from '#lib/retention/storage-retention-sync.js';
	import { createBootController } from '#lib/boot/boot-controller.js';
	import {
		applyWorkspaceChange,
		refreshWorkspace
	} from '#lib/features/workspace/workspace-change.svelte.js';
	import { chatStore, sessionTurns } from '#lib/stores/chat.svelte.js';
	import {
		applySessionRuntimeEvent,
		reconcileActiveSession
	} from '#lib/sessions/session-runtime-events.js';

	let { children } = $props();
	let settingsLoaded = $state(false);
	let isMiniRoute = $derived(
		page.url.pathname === '/mini' || page.url.pathname.startsWith('/mini/')
	);
	let isSettingsRoute = $derived(
		page.url.pathname === '/settings' || page.url.pathname.startsWith('/settings/')
	);
	let previousConnectionStatus = $state(connectionState.status);

	$effect(() => {
		const next = connectionState.status;
		if (!isMiniRoute && !isSettingsRoute)
			notifyConnectionChange(previousConnectionStatus, next);
		previousConnectionStatus = next;
	});
	let dismissedSetupSync = readHasDismissedSetupWizardSync();

	onMount(() => {
		connectionState.startPolling();
		const runtimeEventDeps = {
			getActiveSessionId: () => chatStore.sessionID,
			setRunning: sessionStore.setRunning,
			refreshTranscript: chatStore.refreshTranscript,
			resumeRun: chatStore.resumeRun,
			refreshSession: getSession,
			updateSession: sessionStore.updateSession,
			notePopped: sessionTurns.notePopped,
			ownsCompaction: sessionTurns.ownsCompaction,
			isStreamingFor: chatStore.isStreamingFor,
			hasLocalStream: chatStore.hasLocalStream,
			consumeLocalRunSettled: chatStore.consumeLocalRunSettled
		};
		const stopRuntimeEvents = startRuntimeEventStream(
			(event) => {
				if (event.type === 'personas_changed') {
					void refreshPersonas();
					return;
				}
				if (event.type === 'settings_changed') {
					void refreshRuntime(event.revision);
					return;
				}
				if (event.type === 'session_cleared' && event.session_id) {
					shellStore.clearArtifactsForSession(event.session_id);
				}
				if (event.type === 'run_started' || event.type === 'run_finished') {
					void noteSpaceRun(event.session_id, event.type === 'run_started');
				}
				if (event.type === 'turn_status' && event.session_id) {
					noteSpacePhase(event.session_id, event.phase);
				}
				if (
					(event.type === 'session_cleared' ||
						event.type === 'run_started' ||
						event.type === 'run_finished') &&
					!sessionStore.sessions.some((session) => session.id === event.session_id) &&
					event.session_id !== chatStore.sessionID
				)
					return;
				void applySessionRuntimeEvent(event, runtimeEventDeps);
				if (event.type === 'memory_updated') {
					memoryToastStore.add(event.changes);
				}
				if (event.type === 'skill_review_updated' && !isMiniRoute && !isSettingsRoute) {
					skillUpdatesStore.note(event.skills.map((skill) => skill.name));
					notifySkillReview(event.skills);
				}
				if (event.type === 'skill_curator_merged' && !isMiniRoute && !isSettingsRoute) {
					if (event.skill) skillUpdatesStore.note([event.skill]);
				}
				if (event.type === 'wiki_review_updated' && !isMiniRoute && !isSettingsRoute) {
					notifyWikiReview(event.paths);
				}
				if (event.type === 'skill_curator_deleted' && !isMiniRoute && !isSettingsRoute) {
					notifySkillsDeleted(event.count);
				}
				if (event.type === 'skill_curator_merged' && !isMiniRoute && !isSettingsRoute) {
					notifySkillMerged(event.skill);
				}
				if (event.type === 'memory_compaction_completed') {
					memoryToastStore.addCompaction(event);
				}
				if (event.type === 'inbox_message_created') {
					inboxStore.applyCreated(event.id, event.open_count);
					if (!isSettingsRoute) void notifyNewInboxMessage(event.id);
				}
				if (event.type === 'inbox_message_archived') {
					inboxStore.applyArchived(event.id, event.open_count);
				}
			},
			() => {
				// Changes made while disconnected sent no event.
				if (settingsLoaded) void refreshFromRuntime();
				return reconcileActiveSession(runtimeEventDeps);
			}
		);
		void inboxStore.refreshSummary();
		let skillDraftsTimer: ReturnType<typeof setInterval> | null = null;
		let stopSkillDraftToasts = () => {};
		if (!isMiniRoute && !isSettingsRoute) {
			void skillDraftsStore.refresh();
			skillDraftsTimer = setInterval(() => {
				void skillDraftsStore.refresh();
			}, 30_000);
			stopSkillDraftToasts = startSkillDraftToastWatch({
				isReviewOpen: () =>
					page.url.pathname === '/skills' || page.url.pathname.startsWith('/skills/')
			});
		}
		let stopStorageRetentionSync: (() => void) | null = null;
		// Mini/settings are separate BrowserWindows that share this layout. Only the
		// main window should poll — otherwise each alive window fires the same
		// desktop notification when a job transitions.
		const stopFinishedToasts =
			isMiniRoute || isSettingsRoute
				? () => {}
				: sessionStore.onSessionFinished((session) => {
						notifyBackgroundRunFinished(session, chatStore.sessionID);
					});
		const stopJobNotifications =
			isMiniRoute || isSettingsRoute
				? () => {}
				: startJobNotificationPoller({
						getSettings: () => settingsStore.settings.cometmind.jobs.notifications,
						onNotify: (title, body, job) => {
							window.electronAPI?.notifyJob?.({ title, body });
							if (title === 'Job completed' && job) {
								notifyJobActivity(
									{ kind: 'completed', id: job.id, description: job.description },
									settingsStore.settings.cometmind.jobs.notifications
								);
							}
							if (title === 'Job blocked' && job) {
								notifyJobActivity(
									{ kind: 'blocked', id: job.id, description: job.description },
									settingsStore.settings.cometmind.jobs.notifications
								);
							}
						}
					});
		const unsubscribeSettingsChanged = window.electronAPI?.onDesktopSettingsChanged?.(
			(desktop) => followSettings(settingsStore.compose(desktop))
		);
		const unsubscribeWorkspaceChanged =
			window.electronAPI?.onWorkspaceChanged?.(applyWorkspaceChange);
		const refreshOnFocus = () => {
			if (isMiniRoute || isSettingsRoute) return;
			refreshWorkspace(shellStore.workspacePath);
		};
		window.addEventListener('focus', refreshOnFocus);
		let stopAwaitingRuntime = () => {};
		let unmounted = false;
		void settingsStore.load().then(() => {
			foreground.id = settingsStore.settings.app.personaId;
			settingsLoaded = true;
			if (!unmounted) stopAwaitingRuntime = settingsStore.awaitRuntime();
			stopStorageRetentionSync = startStorageRetentionSync(
				() => settingsStore.settings.cometmind.storage
			);
			if (settingsStore.settings.app.hasSeenIntro) {
				shellStore.closeIntro();
			} else {
				shellStore.openIntro();
			}
		});
		void initializeWorkspace();
		return () => {
			connectionState.stopPolling();
			stopRuntimeEvents();
			stopFinishedToasts();
			stopJobNotifications();
			if (skillDraftsTimer) clearInterval(skillDraftsTimer);
			stopSkillDraftToasts();
			stopStorageRetentionSync?.();
			unmounted = true;
			stopAwaitingRuntime();
			unsubscribeSettingsChanged?.();
			unsubscribeWorkspaceChanged?.();
			window.removeEventListener('focus', refreshOnFocus);
		};
	});

	$effect(() => {
		const vars = heroComposerCssVars(settingsStore.settings.appearance.heroComposer);
		const root = document.documentElement;
		for (const [key, value] of Object.entries(vars)) {
			root.style.setProperty(key, value);
		}
	});

	const boot = createBootController({
		loadSessions: () => {
			void loadSessions();
		},
		refreshModelLimits: () => {
			void settingsStore.refreshModelLimits();
			void refreshFromRuntime();
		},
		ensureWorkspace: (path) => {
			void ensureWorkspace(path).catch(() => {});
		},
		watchWorkspace: (path) => {
			void window.electronAPI?.watchWorkspace?.(path);
		},
		openSetup: () => shellStore.openSetup(),
		clearBootMessage: () => {
			if (shellStore.bootMessage) shellStore.setBootMessage('');
		}
	});

	$effect(() => {
		boot.sync({
			connectionReady: settingsLoaded && connectionState.status === 'ready',
			settingsLoaded,
			runtimeLoaded: settingsStore.runtimeLoaded,
			introOpen: shellStore.introOpen,
			setupOpen: shellStore.setupOpen,
			setupDismissed:
				settingsStore.settings.app.hasDismissedSetupWizard || dismissedSetupSync,
			setupCompleted: settingsStore.settings.app.hasCompletedSetup,
			workspacePath: shellStore.workspacePath,
			skipWatch: isMiniRoute || isSettingsRoute
		});
	});

	async function refreshFromRuntime() {
		await Promise.all([refreshRuntime(), refreshPersonas(true)]);
	}

	async function refreshRuntime(revision?: string) {
		// The next reconnect tries again.
		await settingsStore.refreshRuntime(revision).catch(() => {});
	}

	async function refreshPersonas(force = false) {
		try {
			await settingsStore.refreshPersonas(force);
		} catch {
			return;
		}
		// The open space was deleted.
		if (settingsLoaded && settingsStore.settings.app.personaId !== foreground.id)
			followSettings(settingsStore.settings);
	}

	function followSettings(settings: ProviderSettings) {
		const id = settings.app.personaId;
		if (id !== foreground.id) {
			if (foreground.switching) return;
			if (settingsLoaded && !isSettingsRoute) {
				void switchSpace(id, undefined, settings);
				return;
			}
			foreground.id = id;
			if (settingsLoaded) void loadSessions();
		}
		settingsStore.apply(settings);
	}

	async function initializeWorkspace() {
		try {
			const workspacePath = (await window.electronAPI?.getWorkspacePath?.()) ?? '/';
			shellStore.initializeDefaultWorkspace(workspacePath);
		} catch (err) {
			shellStore.setBootMessage(
				err instanceof Error ? err.message : 'Failed to initialize workspace'
			);
		}
	}

	async function loadSessions() {
		const space = foreground.id;
		try {
			const result = await listAllSessions(space);
			if (space !== foreground.id) return;
			sessionStore.setSessions(result.sessions);
			shellStore.setBootMessage('');
		} catch (err) {
			if (space !== foreground.id) return;
			if (connectionState.status === 'connecting') {
				boot.sessionsFailed();
				return;
			}
			boot.sessionsFailed();
			shellStore.setBootMessage(
				err instanceof Error ? err.message : 'Failed to load sessions'
			);
		}
	}
</script>

<AssistantMarkdownProse />
<!-- Before the shell, so its key handler runs first. -->
{#if !isMiniRoute}<ProviderSignInDialog />{/if}
{#if isMiniRoute}
	{#if settingsLoaded}
		<MiniShell>
			{@render children()}
		</MiniShell>
	{/if}
{:else if isSettingsRoute}
	{@render children()}
{:else}
	<AppShell>
		{@render children()}
	</AppShell>
{/if}
