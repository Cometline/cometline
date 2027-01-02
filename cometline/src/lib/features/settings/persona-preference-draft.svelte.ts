import type {
	HeroComposerAppearance,
	PersonaDiscordGateway,
	PersonaPreferences,
	PersonaPreferenceChanges as PreferencePatch
} from '#lib/types.js';
import { defaultHeroComposerForPersona } from '#lib/hero-composer-appearance.js';
import { formatIdList, parseIdList } from '#lib/cometmind-settings.js';
import { saveUnlessConflict } from './persona-sync';

export type PatchPreferences = (
	id: string,
	changes: PreferencePatch,
	expected?: PreferencePatch
) => Promise<void>;

type Field = keyof PreferencePatch;
type IdList = 'allowedUsers' | 'allowedChannels';

const emptyDiscord = (): PersonaDiscordGateway => ({
	enabled: false,
	botToken: '',
	botTokenEnv: '',
	providerId: '',
	modelId: '',
	allowedUsers: [],
	allowedChannels: [],
	requireMention: true,
	workspacePath: ''
});

export function createPreferenceDraft(
	current: () => PersonaPreferences,
	id: () => string | undefined
) {
	let changes = $state<PreferencePatch>({});
	let expected = $state<PreferencePatch>({});
	// Raw text keeps the newline or comma the user is typing.
	let idListText = $state<Partial<Record<IdList, string>>>({});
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
	const discord = $derived(values.discord ?? emptyDiscord());

	function stage<K extends Field>(key: K, value: PreferencePatch[K], unchanged: boolean) {
		if (unchanged) {
			delete changes[key];
			delete expected[key];
			return;
		}
		if (changes[key] === undefined)
			expected[key] = ($state.snapshot(current()[key]) ?? null) as PreferencePatch[K];
		changes[key] = value ?? null;
	}
	function stageValue<K extends 'heroComposer' | 'discord'>(key: K, value: PreferencePatch[K]) {
		stage(key, value, JSON.stringify(value) === JSON.stringify(current()[key] ?? null));
	}
	function setModel(model: PreferencePatch['defaultModel']) {
		const saved = current().defaultModel;
		stage(
			'defaultModel',
			model,
			model?.providerId === saved?.providerId &&
				model?.modelId === saved?.modelId &&
				!current().legacyModelId
		);
	}
	function setGlow(glow: HeroComposerAppearance | null) {
		stageValue('heroComposer', glow);
	}
	function setDiscord(next: PreferencePatch['discord']) {
		stageValue('discord', next);
	}
	function editDiscord(edit: Partial<PersonaDiscordGateway>) {
		const next = { ...$state.snapshot(discord), ...edit };
		const reverted =
			!current().discord && JSON.stringify(next) === JSON.stringify(emptyDiscord());
		setDiscord(reverted ? null : next);
	}
	function reset() {
		changes = {};
		expected = {};
		idListText = {};
	}
	async function save(target: string, patch: PatchPreferences) {
		const fields = $state.snapshot(changes);
		if (fields.discord) fields.discord.botToken = fields.discord.botToken.trim();
		await saveUnlessConflict({
			guard: $state.snapshot(expected),
			conflict: 'Persona preferences changed.',
			question: 'Persona preferences changed elsewhere. Replace the fields you edited?',
			save: (guard) => (guard ? patch(target, fields, guard) : patch(target, fields))
		});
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
		get discord() {
			return discord;
		},
		editDiscord,
		discordIdList: (key: IdList) => idListText[key] ?? formatIdList(discord[key]),
		editDiscordIdList(key: IdList, text: string) {
			idListText[key] = text;
			editDiscord({ [key]: parseIdList(text) });
		},
		setModel,
		resetGlow: () => setGlow(null),
		reset,
		save
	};
}
