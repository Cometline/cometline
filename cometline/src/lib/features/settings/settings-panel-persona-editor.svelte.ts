import type { AppSettings } from '#lib/types.js';
import { createPreferenceDraft, type PatchPreferences } from './persona-preference-draft.svelte';
import { createReplyGuard, saveUnlessConflict } from './persona-sync';
import { deleteSession, listAllSessions } from '#lib/client/cometmind.js';
import { onPersonasChanged } from '#lib/personas/changes.js';
import { createPersonaRoster, type Persona } from '#lib/personas/roster.js';
import {
	personaApi,
	type PersonaActionResult,
	type PersonaSavePayload,
	type SavePersonaResult
} from './persona-api';
import { DEFAULT_FACE_EXPRESSION } from '#lib/personas/face-action.js';
import {
	FACE_COLORS,
	FACE_SHAPES,
	faceToken,
	resolveAvatarToken,
	type FaceColorId,
	type FaceShapeId
} from '#lib/personas/face-token.js';

export type PersonaAvatarMode = 'face' | 'image';

export type { PersonaSavePayload };
export function createSettingsPanelPersonaEditor(deps: {
	getApp?: () => AppSettings;
	patchPersonaPreferences?: PatchPreferences;
	saveCustomPersona: (payload: PersonaSavePayload) => Promise<SavePersonaResult>;
	deleteCustomPersona: (id: string) => Promise<PersonaActionResult>;
	installPersona?: (id: string) => Promise<SavePersonaResult>;
	resetPersona?: (id: string) => Promise<PersonaActionResult>;
	/** Describes the running state of a persona's Discord gateway. */
	gatewayStatus?: (id: string) => Promise<string>;
}) {
	let soulPreviewOpen = $state(false);
	let soulPreviewText = $state('');
	let soulPreviewLabel = $state('');
	let soulPreviewCopied = $state(false);
	let personaEditorOpen = $state(false);
	let personaFilter = $state<'identity' | 'memory' | 'agent'>('identity');
	let personaEditorId = $state<string | undefined>(undefined);
	/** The saved profile the editor opened on. Undefined when none was stored. */
	let original = $state<Persona>();
	let opened = $state<Persona>();
	let nameDraft = $state<string>();
	let jobDraft = $state<string>();
	let expectedJob = '';
	let nameBaseline = '';
	let originalLabel = $state('');
	const roster = () => createPersonaRoster(deps.getApp?.().personas);
	const latest = $derived(
		deps.getApp
			? createPersonaRoster(deps.getApp().personas).findSpace(personaEditorId)
			: opened
	);
	const row = $derived(latest?.saved ? latest : undefined);
	const savedName = $derived(row?.name ?? originalLabel);
	const savedJob = $derived(latest?.job ?? '');
	const preferences = createPreferenceDraft(
		() =>
			personaEditorId ? (deps.getApp?.().personas.preferences?.[personaEditorId] ?? {}) : {},
		() => personaEditorId
	);
	let savedImage = $state<string>();
	let gatewayStatus = $state('');
	async function refreshGatewayStatus() {
		const id = personaEditorId;
		if (
			!id ||
			!deps.gatewayStatus ||
			!deps.getApp?.().personas.preferences?.[id]?.discord?.enabled
		) {
			gatewayStatus = '';
			return;
		}
		const isCurrent = edit.current();
		const status = await deps.gatewayStatus(id).catch(() => '');
		if (isCurrent()) gatewayStatus = status;
	}
	const edit = createReplyGuard();
	const upload = createReplyGuard();
	function endEdit() {
		edit.restart();
		upload.restart();
		preferences.reset();
	}
	function beginEdit(id: string | undefined, persona?: Persona, label = '', builtin = false) {
		endEdit();
		opened = persona;
		original = persona?.saved ? persona : undefined;
		originalLabel = label;
		nameDraft = undefined;
		jobDraft = undefined;
		savedImage = undefined;
		personaEditorAvatarDataUrl = undefined;
		personaEditorBuiltin = builtin;
		personaEditorId = id;
		personaEditorError = '';
		personaEditorSoul = '';
		personaEditorSoulBaseline = '';
		personaEditorSoulStale = false;
		personaEditorOpen = true;
		gatewayStatus = '';
		return edit.current();
	}

	let personaEditorSoul = $state('');
	let personaEditorAvatarDataUrl = $state<string | undefined>(undefined);
	let personaEditorAvatarToken = $state('');
	let personaEditorAvatarMode = $state<PersonaAvatarMode>('face');
	let personaEditorSavedToken = $state('');
	let personaEditorUndoToken = $state('');
	let personaEditorError = $state('');
	let personaEditorBusy = $state(false);
	let personaEditorBuiltin = $state(false);
	let personaEditorSoulBaseline = $state('');
	let personaEditorSoulStale = $state(false);

	/** Reads the open persona's SOUL; undefined when unreadable or the editor moved on. */
	async function readOpenSoul() {
		if (!personaEditorId) return undefined;
		const isCurrent = edit.current();
		const soul = await personaApi.readSoul(personaEditorId);
		return soul.ok && isCurrent() ? soul.content : undefined;
	}

	async function checkPersonaEditorSoulStale(refreshClean = false) {
		if (!personaEditorOpen || !personaEditorId) {
			personaEditorSoulStale = false;
			return;
		}
		const soul = await readOpenSoul();
		if (soul === undefined) return;
		if (refreshClean && personaEditorSoul === personaEditorSoulBaseline) {
			personaEditorSoulBaseline = personaEditorSoul = soul;
		}
		personaEditorSoulStale = soul !== personaEditorSoulBaseline;
	}

	async function reloadPersonaEditorSoul() {
		const soul = await readOpenSoul();
		if (soul === undefined) return;
		personaEditorSoul = soul;
		personaEditorSoulBaseline = soul;
		personaEditorSoulStale = false;
	}

	function faceFromToken(token: string, seed: string): string {
		const spec = resolveAvatarToken(token, seed);
		if (spec.kind === 'face') return faceToken(spec.shape, DEFAULT_FACE_EXPRESSION, spec.color);
		return faceToken('circle', DEFAULT_FACE_EXPRESSION);
	}

	function modeForToken(token: string, dataUrl?: string): PersonaAvatarMode {
		if (dataUrl && !token) return 'image';
		return 'face';
	}

	function rememberAvatar(token: string) {
		personaEditorSavedToken = token;
		personaEditorUndoToken = '';
		personaEditorAvatarMode = modeForToken(token);
	}

	function pick<T>(items: readonly T[]): T {
		return items[Math.floor(Math.random() * items.length)]!;
	}

	async function openBuiltinSoulPreview(personaId: string, label: string) {
		soulPreviewLabel = label;
		soulPreviewText = 'Loading…';
		soulPreviewOpen = true;
		soulPreviewCopied = false;
		const result = await personaApi.readSoul(personaId);
		soulPreviewText = result.ok ? result.content : `Could not load SOUL: ${result.error}`;
	}

	async function copySoulPreview() {
		try {
			await navigator.clipboard.writeText(soulPreviewText);
			soulPreviewCopied = true;
			setTimeout(() => (soulPreviewCopied = false), 1500);
		} catch {
			/* ignore */
		}
		/* ignore */
	}

	function closeSoulPreview() {
		soulPreviewOpen = false;
	}

	function openBuiltinPersonaEditor(
		id: string,
		label: string,
		persona: Persona = roster().resolveSpace(id)
	) {
		return openExisting(id, label, persona, true);
	}
	function openPersonaEditorForEdit(persona: Persona) {
		return openExisting(persona.id, persona.name, persona, false);
	}
	async function openExisting(id: string, label: string, persona: Persona, builtin: boolean) {
		const isCurrent = beginEdit(id, persona, label, builtin);
		void refreshGatewayStatus();
		await loadAvatar(id, persona);
		if (!isCurrent()) return;
		const soul = await readOpenSoul();
		if (soul === undefined) return;
		personaEditorSoulBaseline = soul;
		if (!personaEditorSoul) personaEditorSoul = soul;
	}

	async function loadAvatar(id: string, persona: Persona) {
		savedImage = undefined;
		personaEditorAvatarDataUrl = undefined;
		const token = persona.avatarToken;
		personaEditorAvatarToken = token ? faceFromToken(token, id) : '';
		rememberAvatar(personaEditorAvatarToken);

		const isCurrent = upload.restart();
		if (!token) {
			const avatar = await personaApi.readAvatar(id);

			if (avatar.ok && isCurrent()) {
				savedImage = personaEditorAvatarDataUrl = avatar.dataUrl;
				personaEditorAvatarMode = 'image';
			}
		}
	}
	const avatarChanged = $derived(
		personaEditorSavedToken !== personaEditorAvatarToken ||
			savedImage !== personaEditorAvatarDataUrl
	);
	function differentAvatar(persona?: Persona) {
		const before = original ?? opened;
		return (
			before?.avatarToken !== persona?.avatarToken ||
			before?.avatarRevision !== persona?.avatarRevision
		);
	}
	async function refreshOpenProfile() {
		if (!personaEditorOpen || !personaEditorId || personaEditorBusy) return;
		const next = latest;
		if (!next || (!next.saved && original)) return;
		if (!avatarChanged && differentAvatar(next)) {
			opened = next;
			original = next.saved ? next : undefined;
			await loadAvatar(personaEditorId, next);
		}
		await checkPersonaEditorSoulStale(true);
	}
	function watchExternalChanges() {
		return onPersonasChanged(() => {
			void refreshOpenProfile();
			if (personaEditorOpen) void refreshGatewayStatus();
		});
	}
	async function resetBuiltinPersona(id: string) {
		if (!window.confirm('Reset the profile, including job, avatar and SOUL?')) return false;
		const result = await (deps.resetPersona ?? personaApi.reset)(id);
		if (!result.ok) {
			personaEditorError = result.error;
			return;
		}
		return true;
	}

	async function resetOpenBuiltinPersona() {
		if (!personaEditorId) return;
		if (await resetBuiltinPersona(personaEditorId)) closePersonaEditor();
	}

	function openPersonaEditorForCreate() {
		beginEdit(undefined);
		personaEditorAvatarToken = faceToken('circle', DEFAULT_FACE_EXPRESSION);
		rememberAvatar(personaEditorAvatarToken);
	}

	function closePersonaEditor() {
		if (personaEditorBusy) return;
		endEdit();
		personaEditorOpen = false;
	}

	function setPersonaAvatarMode(mode: PersonaAvatarMode) {
		upload.restart();
		personaEditorAvatarMode = mode;
		if (mode === 'face') {
			personaEditorAvatarToken = faceFromToken(
				personaEditorAvatarToken,
				personaEditorId ?? nameDraft ?? savedName
			);
			personaEditorAvatarDataUrl = undefined;
			return;
		}
		personaEditorAvatarToken = '';
	}

	function shufflePersonaAvatar() {
		const current = personaEditorAvatarToken;
		personaEditorUndoToken = current;
		personaEditorAvatarMode = 'face';
		personaEditorAvatarDataUrl = undefined;
		let next = current;
		for (let i = 0; i < 8 && next === current; i++) {
			next = faceToken(
				pick(FACE_SHAPES).id as FaceShapeId,
				DEFAULT_FACE_EXPRESSION,
				pick(FACE_COLORS).id as FaceColorId
			);
		}
		personaEditorAvatarToken = next;
	}

	function undoPersonaAvatar() {
		if (!personaEditorUndoToken) return;
		personaEditorAvatarToken = personaEditorUndoToken;
		personaEditorUndoToken = '';
		personaEditorAvatarMode = modeForToken(personaEditorAvatarToken);
		personaEditorAvatarDataUrl = undefined;
	}

	function onPersonaAvatarFileChange(event: Event) {
		const input = event.target as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		const isCurrent = upload.restart();
		const reader = new FileReader();
		reader.onload = () => {
			if (!isCurrent() || !personaEditorOpen || personaEditorAvatarMode !== 'image') return;
			personaEditorAvatarDataUrl = String(reader.result);
			personaEditorAvatarToken = '';
		};
		reader.readAsDataURL(file);
	}

	async function saveProfile() {
		const name = (nameDraft ?? savedName).trim();
		if (!name) throw new Error('Give your persona a name.');
		if (!personaEditorSoul.trim()) throw new Error('SOUL content cannot be empty.');
		if (personaEditorAvatarMode === 'image' && !personaEditorAvatarDataUrl)
			throw new Error('Choose an image for this persona.');
		if (
			nameDraft !== undefined &&
			savedName !== nameBaseline &&
			!window.confirm('Name changed elsewhere. Replace it?')
		)
			return false;
		if (
			avatarChanged &&
			differentAvatar(latest) &&
			!window.confirm('Avatar changed elsewhere. Replace it?')
		)
			return false;
		const payload: PersonaSavePayload = {
			id: personaEditorId,
			name,
			soulMarkdown: personaEditorSoul,
			...(row ? { requireExisting: true } : {}),
			...(jobDraft !== undefined ? { job: jobDraft.trim() } : {}),
			...(avatarChanged || !row
				? {
						avatarToken: personaEditorAvatarToken,
						avatarDataUrl: personaEditorAvatarToken
							? undefined
							: personaEditorAvatarDataUrl
					}
				: {})
		};
		const persona = await saveUnlessConflict({
			guard: payload.job !== undefined ? expectedJob : undefined,
			conflict: 'Persona job changed.',
			question: 'Persona job changed elsewhere. Replace it with your edit?',
			save: async (guard) => {
				const result = await deps.saveCustomPersona(
					guard === undefined ? payload : { ...payload, expectedJob: guard }
				);
				if (!result.ok) throw new Error(result.error);
				return result.persona;
			}
		});
		original = opened = persona;
		personaEditorId = persona.id;
		nameDraft = undefined;
		jobDraft = undefined;
		personaEditorSoulBaseline = personaEditorSoul;
		personaEditorSavedToken = personaEditorAvatarToken;
		savedImage = personaEditorAvatarDataUrl;

		return true;
	}
	async function submitPersonaEditor() {
		if (personaEditorBusy) return;
		personaEditorError = '';
		personaEditorBusy = true;
		try {
			if (original && (!row || row.createdAt !== original.createdAt))
				throw new Error('This persona was removed.');
			const profileChanged =
				!personaEditorId ||
				nameDraft !== undefined ||
				jobDraft !== undefined ||
				avatarChanged ||
				personaEditorSoul !== personaEditorSoulBaseline;
			if (profileChanged || !preferences.dirty) {
				await checkPersonaEditorSoulStale();
				if (personaEditorSoulStale)
					throw new Error(
						'The SOUL changed underneath this editor. Reload the latest version before saving.'
					);
			}
			if (profileChanged && !(await saveProfile())) return;
			if (preferences.dirty) {
				if (!personaEditorId || !deps.patchPersonaPreferences)
					throw new Error('Persona preferences unavailable.');
				await preferences.save(personaEditorId, deps.patchPersonaPreferences);
			}
			personaEditorOpen = false;
		} catch (error) {
			personaEditorError = error instanceof Error ? error.message : String(error);
		} finally {
			personaEditorBusy = false;
		}
	}

	async function installCatalogPersona(id: string) {
		personaEditorError = '';
		const result = await (deps.installPersona ?? personaApi.install)(id);
		if (!result.ok) personaEditorError = result.error;
	}

	async function removeCustomPersona(id: string) {
		// CometMind rejects unknown ids and members that cannot be deleted.
		const known = roster().findSpace(id);
		if (known?.canReset) return;
		const result = await deps.deleteCustomPersona(id);
		if (!result.ok) {
			personaEditorError = result.error;
			return;
		}
		const listed = await listAllSessions(id).catch(() => null);
		await Promise.all((listed?.sessions ?? []).map((session) => deleteSession(session.id)));
	}

	async function removeOpenPersona() {
		const id = personaEditorId;
		if (!id || personaEditorBusy || personaEditorBuiltin) return;
		if (!window.confirm(`Delete ${savedName}, preferences and all chats?`)) return;
		personaEditorError = '';
		personaEditorBusy = true;
		try {
			await removeCustomPersona(id);
		} catch (error) {
			personaEditorError = error instanceof Error ? error.message : String(error);
		} finally {
			personaEditorBusy = false;
		}
		if (!personaEditorError) closePersonaEditor();
	}

	return {
		get soulPreviewOpen() {
			return soulPreviewOpen;
		},
		get soulPreviewText() {
			return soulPreviewText;
		},
		get soulPreviewLabel() {
			return soulPreviewLabel;
		},
		get soulPreviewCopied() {
			return soulPreviewCopied;
		},
		get personaEditorOpen() {
			return personaEditorOpen;
		},
		get personaFilter() {
			return personaFilter;
		},
		setPersonaFilter(next: 'identity' | 'memory' | 'agent') {
			personaFilter = next;
		},
		get personaEditorId() {
			return personaEditorId;
		},
		get personaEditorName() {
			return nameDraft ?? savedName;
		},
		set personaEditorName(value: string) {
			if (nameDraft === undefined) nameBaseline = savedName;
			nameDraft = value === savedName ? undefined : value;
		},
		get personaEditorJob() {
			return jobDraft ?? savedJob;
		},
		set personaEditorJob(value: string) {
			if (typeof value !== 'string') return;
			if (jobDraft === undefined) expectedJob = row?.job ?? '';
			jobDraft = value === savedJob ? undefined : value;
		},
		get personaEditorSoul() {
			return personaEditorSoul;
		},
		set personaEditorSoul(value: string) {
			personaEditorSoul = value;
		},
		get personaEditorAvatarDataUrl() {
			return personaEditorAvatarDataUrl;
		},
		get personaEditorAvatarToken() {
			return personaEditorAvatarToken;
		},
		set personaEditorAvatarToken(value: string) {
			personaEditorAvatarToken = value;
			if (value.trim()) personaEditorAvatarDataUrl = undefined;
		},
		get personaEditorAvatarMode() {
			return personaEditorAvatarMode;
		},
		get personaEditorSavedToken() {
			return personaEditorSavedToken;
		},
		get personaEditorCanUndo() {
			return Boolean(personaEditorUndoToken);
		},
		get personaEditorError() {
			return personaEditorError;
		},
		get personaEditorBusy() {
			return personaEditorBusy;
		},
		get personaEditorBuiltin() {
			return personaEditorBuiltin;
		},
		get personaEditorSoulStale() {
			return personaEditorSoulStale;
		},
		get gatewayStatus() {
			return gatewayStatus;
		},
		preferences,
		openBuiltinPersonaEditor,
		resetBuiltinPersona,
		resetOpenBuiltinPersona,

		openBuiltinSoulPreview,
		copySoulPreview,
		closeSoulPreview,
		openPersonaEditorForCreate,
		openPersonaEditorForEdit,
		closePersonaEditor,
		setPersonaAvatarMode,
		shufflePersonaAvatar,
		undoPersonaAvatar,
		onPersonaAvatarFileChange,
		submitPersonaEditor,
		watchExternalChanges,
		reloadPersonaEditorSoul,
		installCatalogPersona,
		removeCustomPersona,
		removeOpenPersona
	};
}
