import type {
	HeroComposerAppearance,
	PersonaPreferences,
	PersonaPreferenceChanges as PreferencePatch
} from '#lib/types.js';
import { defaultHeroComposerForPersona } from '#lib/hero-composer-appearance.js';

export type PatchPreferences = (
	id: string,
	changes: PreferencePatch,
	expected?: PreferencePatch
) => Promise<void>;

export function createPreferenceDraft(
	current: () => PersonaPreferences,
	id: () => string | undefined
) {
	let changes = $state<PreferencePatch>({});
	let expected = $state<PreferencePatch>({});
	const values = $derived<PersonaPreferences>({
		...(changes.defaultModel === undefined
			? { defaultModel: current().defaultModel, legacyModelId: current().legacyModelId }
			: { defaultModel: changes.defaultModel ?? undefined }),
		heroComposer:
			changes.heroComposer === undefined
				? current().heroComposer
				: (changes.heroComposer ?? undefined),
		discord: changes.discord === undefined ? current().discord : (changes.discord ?? undefined)
	});
	function setModel(model: PreferencePatch['defaultModel']) {
		const saved = current().defaultModel;
		if (
			model?.providerId === saved?.providerId &&
			model?.modelId === saved?.modelId &&
			!current().legacyModelId
		) {
			delete changes.defaultModel;
			delete expected.defaultModel;
		} else {
			if (changes.defaultModel === undefined)
				expected.defaultModel = saved ? { ...saved } : null;
			changes.defaultModel = model ?? null;
		}
	}
	function setGlow(glow: HeroComposerAppearance | null) {
		const saved = current().heroComposer ?? null;
		if (JSON.stringify(glow) === JSON.stringify(saved)) {
			delete changes.heroComposer;
			delete expected.heroComposer;
		} else {
			if (changes.heroComposer === undefined) expected.heroComposer = $state.snapshot(saved);
			changes.heroComposer = glow;
		}
	}
	function setDiscord(discord: PreferencePatch['discord']) {
		const saved = current().discord ?? null;
		if (JSON.stringify(discord) === JSON.stringify(saved)) {
			delete changes.discord;
			delete expected.discord;
		} else {
			if (changes.discord === undefined) expected.discord = $state.snapshot(saved);
			changes.discord = discord ?? null;
		}
	}
	function reset() {
		changes = {};
		expected = {};
	}
	async function save(target: string, patch: PatchPreferences) {
		const fields = $state.snapshot(changes);
		try {
			await patch(target, fields, $state.snapshot(expected));
		} catch (error) {
			if (
				!String(error).includes('Persona preferences changed.') ||
				!window.confirm(
					'Persona preferences changed elsewhere. Replace the fields you edited?'
				)
			)
				throw error;
			await patch(target, fields);
		}
		reset();
	}
	return {
		get values() {
			return values;
		},
		get dirty() {
			return Object.keys(changes).length > 0;
		},
		get glow() {
			return values.heroComposer ?? defaultHeroComposerForPersona(id() ?? '');
		},
		set glow(value: HeroComposerAppearance) {
			setGlow(value);
		},
		setModel,
		setDiscord,
		resetGlow: () => setGlow(null),
		reset,
		save
	};
}
