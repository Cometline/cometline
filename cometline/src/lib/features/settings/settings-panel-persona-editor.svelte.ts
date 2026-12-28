import { deleteSession, listAllSessions } from '#lib/client/cometmind.js';
import type { DeleteCustomPersonaResult, SaveCustomPersonaResult } from '#lib/electron-api.js';
import { personaAvatarCache } from '#lib/personas/avatar-cache.svelte.js';
import { DEFAULT_PERSONA_ID, ORB_FACE_TOKEN, ORB_JOB } from '#lib/personas/builtins.js';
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

export interface CustomPersonaLike {
	id: string;
	name: string;
	job?: string;
	avatarPath: string;
	avatarToken: string;
	soulPath: string;
	createdAt: number;
}

export function createSettingsPanelPersonaEditor(deps: {
	saveCustomPersona: (payload: {
		id?: string;
		name: string;
		soulMarkdown: string;
		avatarDataUrl?: string;
		avatarToken?: string;
		job?: string;
	}) => Promise<SaveCustomPersonaResult>;
	deleteCustomPersona: (id: string) => Promise<DeleteCustomPersonaResult>;
}) {
	let customPersonas = $state<CustomPersonaLike[]>([]);
	let soulPreviewOpen = $state(false);
	let soulPreviewText = $state('');
	let soulPreviewLabel = $state('');
	let soulPreviewCopied = $state(false);
	let personaEditorOpen = $state(false);
	let personaEditorId = $state<string | undefined>(undefined);
	let personaEditorName = $state('');
	let personaEditorJob = $state('');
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
	let personaOverrides = $state<CustomPersonaLike[]>([]);
	let uploadGeneration = 0;

	async function capturePersonaEditorSoulBaseline(personaId: string | undefined) {
		if (!window.electronAPI?.readBuiltinSoul || !personaId) {
			personaEditorSoulBaseline = personaEditorSoul;
			personaEditorSoulStale = false;
			return;
		}
		const soul = await window.electronAPI.readBuiltinSoul(personaId);
		personaEditorSoulBaseline = soul.ok ? soul.content : personaEditorSoul;
		personaEditorSoulStale = false;
	}

	async function checkPersonaEditorSoulStale() {
		if (!personaEditorOpen || !personaEditorId || !window.electronAPI?.readBuiltinSoul) {
			personaEditorSoulStale = false;
			return;
		}
		const soul = await window.electronAPI.readBuiltinSoul(personaEditorId);
		if (!soul.ok) return;
		personaEditorSoulStale = soul.content !== personaEditorSoulBaseline;
	}

	async function reloadPersonaEditorSoul() {
		if (!personaEditorId || !window.electronAPI?.readBuiltinSoul) return;
		const soul = await window.electronAPI.readBuiltinSoul(personaEditorId);
		if (!soul.ok) return;
		personaEditorSoul = soul.content;
		await capturePersonaEditorSoulBaseline(personaEditorId);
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

	async function refreshCustomPersonas() {
		if (!window.electronAPI?.listCustomPersonas) return;
		const listed = await window.electronAPI.listCustomPersonas();
		personaOverrides = listed.filter((persona) => persona.id === 'orb');
		customPersonas = listed.filter((persona) => persona.id !== 'orb');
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

	function personaLabel(id: string, fallback: string) {
		return personaOverrides.find((persona) => persona.id === id)?.name || fallback;
	}

	async function openBuiltinPersonaEditor(id: string, label: string) {
		personaEditorBuiltin = true;
		personaEditorId = id;
		personaEditorName = personaLabel(id, label);
		personaEditorJob =
			personaOverrides.find((persona) => persona.id === id)?.job ??
			(id === 'orb' ? ORB_JOB : '');
		personaEditorAvatarDataUrl = undefined;
		personaEditorAvatarToken =
			personaOverrides.find((persona) => persona.id === id)?.avatarToken ??
			(id === 'orb' ? ORB_FACE_TOKEN : '');
		if (personaEditorAvatarToken) {
			personaEditorAvatarToken = faceFromToken(personaEditorAvatarToken, id);
		}
		rememberAvatar(personaEditorAvatarToken);
		personaEditorError = '';
		personaEditorSoul = '';
		personaEditorOpen = true;
		uploadGeneration += 1;
		if (!personaEditorAvatarToken && window.electronAPI?.readPersonaAvatar) {
			const avatar = await window.electronAPI.readPersonaAvatar(id);
			if (avatar.ok) {
				personaEditorAvatarDataUrl = avatar.dataUrl;
				personaEditorAvatarMode = 'image';
			}
		}
		if (window.electronAPI?.readBuiltinSoul) {
			const soul = await window.electronAPI.readBuiltinSoul(id);
			if (soul.ok) personaEditorSoul = soul.content;
		}
		await capturePersonaEditorSoulBaseline(id);
	}

	async function resetBuiltinPersona(id: string) {
		if (!window.electronAPI?.resetBuiltinPersona) return;
		const result = await window.electronAPI.resetBuiltinPersona(id);
		if (!result.ok) return;
		personaOverrides = personaOverrides.filter((persona) => persona.id !== id);
		personaAvatarCache.invalidate(id);
	}

	async function resetOpenBuiltinPersona() {
		if (!personaEditorId) return;
		await resetBuiltinPersona(personaEditorId);
		personaEditorOpen = false;
	}

	function openPersonaEditorForCreate() {
		personaEditorBuiltin = false;
		personaEditorId = undefined;
		personaEditorName = '';
		personaEditorJob = '';
		personaEditorSoul = '';
		personaEditorAvatarDataUrl = undefined;
		personaEditorAvatarToken = faceToken('circle', DEFAULT_FACE_EXPRESSION);
		rememberAvatar(personaEditorAvatarToken);
		personaEditorError = '';
		personaEditorOpen = true;
		uploadGeneration += 1;
	}

	async function openPersonaEditorForEdit(persona: CustomPersonaLike) {
		personaEditorBuiltin = false;
		personaEditorId = persona.id;
		personaEditorName = persona.name;
		personaEditorJob = persona.job ?? '';
		personaEditorAvatarDataUrl = undefined;
		personaEditorAvatarToken = persona.avatarToken;
		if (personaEditorAvatarToken) {
			personaEditorAvatarToken = faceFromToken(personaEditorAvatarToken, persona.id);
		}
		rememberAvatar(personaEditorAvatarToken);
		personaEditorError = '';
		personaEditorSoul = '';
		uploadGeneration += 1;
		if (!persona.avatarToken && window.electronAPI?.readPersonaAvatar) {
			const avatar = await window.electronAPI.readPersonaAvatar(persona.id);
			if (avatar.ok) {
				personaEditorAvatarDataUrl = avatar.dataUrl;
				personaEditorAvatarMode = 'image';
			}
		}
		personaEditorOpen = true;
		if (window.electronAPI?.readBuiltinSoul) {
			const soul = await window.electronAPI.readBuiltinSoul(persona.id);
			if (soul.ok) personaEditorSoul = soul.content;
		}
		await capturePersonaEditorSoulBaseline(persona.id);
	}

	function closePersonaEditor() {
		personaEditorOpen = false;
		uploadGeneration += 1;
	}

	function setPersonaAvatarMode(mode: PersonaAvatarMode) {
		uploadGeneration += 1;
		personaEditorAvatarMode = mode;
		if (mode === 'face') {
			personaEditorAvatarToken = faceFromToken(
				personaEditorAvatarToken,
				personaEditorId ?? personaEditorName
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
		const generation = ++uploadGeneration;
		const reader = new FileReader();
		reader.onload = () => {
			if (
				generation !== uploadGeneration ||
				!personaEditorOpen ||
				personaEditorAvatarMode !== 'image'
			)
				return;
			personaEditorAvatarDataUrl = String(reader.result);
			personaEditorAvatarToken = '';
		};
		reader.readAsDataURL(file);
	}

	async function submitPersonaEditor() {
		personaEditorError = '';
		await checkPersonaEditorSoulStale();
		if (personaEditorSoulStale) {
			personaEditorError =
				'The SOUL changed underneath this editor. Reload the latest version before saving.';
			return;
		}
		if (!personaEditorName.trim()) {
			personaEditorError = 'Give your persona a name.';
			return;
		}
		if (!personaEditorSoul.trim()) {
			personaEditorError = 'SOUL content cannot be empty.';
			return;
		}
		if (personaEditorAvatarMode === 'image' && !personaEditorAvatarDataUrl) {
			personaEditorError = 'Choose an image for this persona.';
			return;
		}
		if (personaEditorAvatarMode === 'face') {
			personaEditorAvatarToken = faceFromToken(
				personaEditorAvatarToken,
				personaEditorId ?? personaEditorName
			);
		}
		personaEditorBusy = true;
		try {
			const result = await deps.saveCustomPersona({
				id: personaEditorId,
				name: personaEditorName.trim(),
				job: personaEditorJob.trim(),
				soulMarkdown: personaEditorSoul,
				avatarDataUrl: personaEditorAvatarToken ? undefined : personaEditorAvatarDataUrl,
				avatarToken: personaEditorAvatarToken
			});
			if (!result.ok) {
				personaEditorError = result.error;
				return;
			}
			personaEditorOpen = false;
			if (personaEditorBuiltin) {
				personaOverrides = [
					...personaOverrides.filter((persona) => persona.id !== result.persona.id),
					result.persona
				];
			}
			await refreshCustomPersonas();
			personaAvatarCache.invalidate(result.persona.id);
		} finally {
			personaEditorBusy = false;
		}
	}

	async function installCatalogPersona(
		id: string,
		name: string,
		avatarDataUrl: string,
		soulMarkdown: string
	) {
		personaEditorError = '';
		if (customPersonas.some((persona) => persona.id === id)) return;
		if (!soulMarkdown.trim()) {
			personaEditorError = 'SOUL content cannot be empty.';
			return;
		}
		if (!avatarDataUrl.startsWith('data:image/')) {
			personaEditorError = 'Choose an image for this persona.';
			return;
		}
		const result = await deps.saveCustomPersona({
			id,
			name,
			job: '',
			soulMarkdown,
			avatarDataUrl,
			avatarToken: ''
		});
		if (!result.ok) {
			personaEditorError = result.error;
			return;
		}
		await refreshCustomPersonas();
	}

	async function removeCustomPersona(id: string) {
		if (id === DEFAULT_PERSONA_ID) return;
		const result = await deps.deleteCustomPersona(id);
		if (!result.ok) return;
		const listed = await listAllSessions(id).catch(() => null);
		await Promise.all((listed?.sessions ?? []).map((session) => deleteSession(session.id)));
		await refreshCustomPersonas();
	}

	return {
		get customPersonas() {
			return customPersonas;
		},
		get personaOverrides() {
			return personaOverrides;
		},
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
		get personaEditorId() {
			return personaEditorId;
		},
		get personaEditorName() {
			return personaEditorName;
		},
		set personaEditorName(value: string) {
			personaEditorName = value;
		},
		get personaEditorJob() {
			return personaEditorJob;
		},
		set personaEditorJob(value: string) {
			personaEditorJob = value;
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
		personaLabel,
		openBuiltinPersonaEditor,
		resetBuiltinPersona,
		resetOpenBuiltinPersona,
		refreshCustomPersonas,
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
		checkPersonaEditorSoulStale,
		reloadPersonaEditorSoul,
		installCatalogPersona,
		removeCustomPersona
	};
}
