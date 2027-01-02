import type { AppSettings, CustomPersona } from '#lib/types.js';
import { createPreferenceDraft, type PatchPreferences } from './persona-preference-draft.svelte';
import { createReplyGuard, saveUnlessConflict } from './persona-sync';
import { deleteSession, listAllSessions } from '#lib/client/cometmind.js';
import type {
	DeleteCustomPersonaResult,
	SaveCustomPersonaResult,
	ElectronAPI
} from '#lib/electron-api.js';
import { personaRoster } from '#lib/personas/roster.svelte.js';
import { createPersonaRoster } from '#lib/personas/roster.js';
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

export type PersonaSavePayload = Parameters<ElectronAPI['saveCustomPersona']>[0];
export function createSettingsPanelPersonaEditor(deps: {
	getApp?: () => AppSettings;
	patchPersonaPreferences?: PatchPreferences;
	saveCustomPersona: (payload: PersonaSavePayload) => Promise<SaveCustomPersonaResult>;
	deleteCustomPersona: (id: string) => Promise<DeleteCustomPersonaResult>;
}) {
	let soulPreviewOpen = $state(false);
	let soulPreviewText = $state('');
	let soulPreviewLabel = $state('');
	let soulPreviewCopied = $state(false);
	let personaEditorOpen = $state(false);
	let personaFilter = $state<'identity' | 'memory' | 'agent'>('identity');
	let personaEditorId = $state<string | undefined>(undefined);
	let original = $state<CustomPersona>();
	let nameDraft = $state<string>();
	let jobDraft = $state<string>();
	let expectedJob = '';
	let nameBaseline = '';
	let originalLabel = $state('');
	const row = $derived(
		deps.getApp
			? deps.getApp().personas.custom.find((item) => item.id === personaEditorId)
			: original
	);
	const savedName = $derived(row?.name ?? originalLabel);
	const savedJob = $derived(
		createPersonaRoster(row ? [row] : []).findSpace(personaEditorId)?.job ?? ''
	);
	const preferences = createPreferenceDraft(
		() =>
			personaEditorId ? (deps.getApp?.().personas.preferences?.[personaEditorId] ?? {}) : {},
		() => personaEditorId
	);
	let savedImage = $state<string>();
	const edit = createReplyGuard();
	const upload = createReplyGuard();
	function endEdit() {
		edit.restart();
		upload.restart();
		preferences.reset();
	}
	function beginEdit(
		id: string | undefined,
		persona?: CustomPersona,
		label = '',
		builtin = false
	) {
		endEdit();
		original = persona;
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
		if (!personaEditorId || !window.electronAPI?.readBuiltinSoul) return undefined;
		const isCurrent = edit.current();
		const soul = await window.electronAPI.readBuiltinSoul(personaEditorId);
		return soul.ok && isCurrent() ? soul.content : undefined;
	}

	async function checkPersonaEditorSoulStale(refreshClean = false) {
		if (!personaEditorOpen || !personaEditorId || !window.electronAPI?.readBuiltinSoul) {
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
		if (!window.electronAPI?.readBuiltinSoul) {
			soulPreviewText = 'SOUL preview is only available in the desktop app.';
			return;
		}
		const result = await window.electronAPI.readBuiltinSoul(personaId);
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
		override = deps.getApp?.().personas.custom.find((item) => item.id === id)
	) {
		return openExisting(id, label, override, true);
	}
	function openPersonaEditorForEdit(persona: CustomPersona) {
		return openExisting(persona.id, persona.name, persona, false);
	}
	async function openExisting(
		id: string,
		label: string,
		persona: CustomPersona | undefined,
		builtin: boolean
	) {
		const isCurrent = beginEdit(id, persona, label, builtin);
		await loadAvatar(id, persona);
		if (!isCurrent()) return;
		const soul = await readOpenSoul();
		if (soul === undefined) return;
		personaEditorSoulBaseline = soul;
		if (!personaEditorSoul) personaEditorSoul = soul;
	}

	async function loadAvatar(id: string, persona?: CustomPersona) {
		savedImage = undefined;
		personaEditorAvatarDataUrl = undefined;
		const token = createPersonaRoster(persona ? [persona] : []).resolveSpace(id).avatarToken;
		personaEditorAvatarToken = token ? faceFromToken(token, id) : '';
		rememberAvatar(personaEditorAvatarToken);

		const isCurrent = upload.restart();
		if (!token && window.electronAPI?.readPersonaAvatar) {
			const avatar = await window.electronAPI.readPersonaAvatar(id);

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
	function differentAvatar(persona?: CustomPersona) {
		return (
			original?.avatarToken !== persona?.avatarToken ||
			original?.avatarPath !== persona?.avatarPath
		);
	}
	async function refreshOpenProfile(app: AppSettings) {
		if (!personaEditorOpen || !personaEditorId || personaEditorBusy) return;
		const latest = app.personas.custom.find((item) => item.id === personaEditorId);
		if (!latest && original) return;
		if (!avatarChanged && differentAvatar(latest)) {
			original = latest;
			await loadAvatar(personaEditorId, latest);
		}
		await checkPersonaEditorSoulStale(true);
	}
	function watchExternalChanges() {
		const stopSoul = window.electronAPI?.onSoulReviewsChanged?.(() => {
			void checkPersonaEditorSoulStale();
		});
		const stopSettings = window.electronAPI?.onProviderSettingsChanged?.((settings) => {
			void refreshOpenProfile(settings.app);
		});
		return () => {
			stopSoul?.();
			stopSettings?.();
		};
	}
	async function resetBuiltinPersona(id: string) {
		if (
			!window.electronAPI?.resetBuiltinPersona ||
			!window.confirm('Reset the profile, including job, avatar and SOUL?')
		)
			return false;
		const result = await window.electronAPI.resetBuiltinPersona(id);
		if (!result.ok) {
			personaEditorError = result.error;
			return;
		}
		personaRoster.invalidateAvatar(id);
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
			differentAvatar(row) &&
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
		original = persona;
		personaEditorId = persona.id;
		nameDraft = undefined;
		jobDraft = undefined;
		personaEditorSoulBaseline = personaEditorSoul;
		personaEditorSavedToken = personaEditorAvatarToken;
		savedImage = personaEditorAvatarDataUrl;
		personaRoster.invalidateAvatar(persona.id);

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

	async function installCatalogPersona(id: string, name: string, soulMarkdown: string) {
		personaEditorError = '';
		const persona = createPersonaRoster(deps.getApp?.().personas.custom).findSpace(id);
		if (!persona?.canInstall) return;
		if (!soulMarkdown.trim()) {
			personaEditorError = 'SOUL content cannot be empty.';
			return;
		}
		const result = await deps.saveCustomPersona({
			id,
			name,
			installOnly: true,
			soulMarkdown,
			avatarToken: persona.avatarToken
		});
		if (!result.ok) {
			personaEditorError = result.error;
			return;
		}
	}

	async function removeCustomPersona(id: string) {
		// Members that exist without a saved row cannot be deleted. Electron rejects unknown ids.
		if (createPersonaRoster().findMember(id)?.canDelete === false) return;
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
