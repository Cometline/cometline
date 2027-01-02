import * as api from '#lib/generated/cometmind-api/index.js';
import type { Persona, PersonaSnapshot } from '#lib/personas/roster.js';
import type {
	HeroComposerAppearance,
	PersonaDiscordGateway,
	PersonaPreferenceChanges,
	PersonaPreferences
} from '#lib/types.js';
import { request } from './transport';

export interface PersonaSavePayload {
	id?: string;
	name: string;
	soulMarkdown: string;
	job?: string;
	expectedJob?: string;
	avatarToken?: string;
	avatarDataUrl?: string;
	requireExisting?: boolean;
}

export interface SoulProposal {
	reason: string;
	proposedAt: number;
	currentContent: string;
	proposedContent: string;
	stale: boolean;
	oversized: boolean;
}

/** One persona's pending SOUL proposal and earlier versions. */
export interface SoulReview {
	personaId: string;
	personaName: string;
	proposal: SoulProposal | null;
	history: { id: string; createdAt: number }[];
}

type Model = NonNullable<PersonaPreferences['defaultModel']>;
type Colors = NonNullable<HeroComposerAppearance['customPreset']>;

function toPersona(p: api.Persona): Persona {
	return {
		id: p.id,
		name: p.name,
		job: p.job,
		avatarToken: p.avatar_token,
		avatarRevision: p.avatar_revision,
		canDelete: p.can_delete,
		canReset: p.can_reset,
		canInstall: p.can_install,
		saved: p.saved,
		createdAt: p.created_at
	};
}

const toModel = (m: api.PersonaModel): Model => ({
	providerId: m.provider_id,
	modelId: m.model_id
});
const fromModel = (m: Model): api.PersonaModel => ({
	provider_id: m.providerId,
	model_id: m.modelId
});

const toColors = (c: api.PersonaGlowColors): Colors => ({
	glowColor: c.glow_color,
	ringColor: c.ring_color
});
const fromColors = (c: Colors): api.PersonaGlowColors => ({
	glow_color: c.glowColor,
	ring_color: c.ringColor
});

function toGlow(g: api.PersonaGlow): HeroComposerAppearance {
	return {
		presetId: g.preset_id,
		...toColors(g),
		...(g.custom_preset ? { customPreset: toColors(g.custom_preset) } : {})
	};
}
function fromGlow(g: HeroComposerAppearance): api.PersonaGlow {
	return {
		preset_id: g.presetId,
		...fromColors(g),
		...(g.customPreset ? { custom_preset: fromColors(g.customPreset) } : {})
	};
}

function toDiscord(d: api.PersonaDiscord): PersonaDiscordGateway {
	return {
		enabled: d.enabled,
		botToken: d.bot_token ?? '',
		botTokenEnv: d.bot_token_env,
		providerId: d.provider_id,
		modelId: d.model_id,
		allowedUsers: d.allowed_users,
		allowedChannels: d.allowed_channels,
		requireMention: d.require_mention,
		workspacePath: d.workspace_path
	};
}
function fromDiscord(d: PersonaDiscordGateway): api.PersonaDiscord {
	return {
		enabled: d.enabled,
		bot_token: d.botToken,
		bot_token_env: d.botTokenEnv,
		provider_id: d.providerId,
		model_id: d.modelId,
		allowed_users: d.allowedUsers,
		allowed_channels: d.allowedChannels,
		require_mention: d.requireMention,
		workspace_path: d.workspacePath
	};
}

function toPreferences(p: api.PersonaPreferences): PersonaPreferences {
	return {
		...(p.default_model ? { defaultModel: toModel(p.default_model) } : {}),
		...(p.glow ? { heroComposer: toGlow(p.glow) } : {}),
		...(p.discord ? { discord: toDiscord(p.discord) } : {}),
		...(p.legacy_model_id ? { legacyModelId: p.legacy_model_id } : {}),
		...(p.model_imported ? { modelImported: true } : {})
	};
}

export function toPersonaSnapshot(r: api.PersonaRoster): PersonaSnapshot {
	return {
		revision: r.revision,
		defaultId: r.default_id,
		members: r.members.map(toPersona),
		spaces: r.spaces.map(toPersona),
		preferences: Object.fromEntries(
			Object.entries(r.preferences).map(([id, p]) => [id, toPreferences(p)])
		)
	};
}

function field<A, B>(value: A | null, map: (value: A) => B): B | null {
	return value === null ? null : map(value);
}

function fromChanges(c: PersonaPreferenceChanges): api.PersonaPreferenceChanges {
	return {
		...(c.defaultModel !== undefined
			? { default_model: field(c.defaultModel, fromModel) }
			: {}),
		...(c.heroComposer !== undefined ? { glow: field(c.heroComposer, fromGlow) } : {}),
		...(c.discord !== undefined ? { discord: field(c.discord, fromDiscord) } : {})
	};
}

export async function listPersonas(): Promise<PersonaSnapshot> {
	return toPersonaSnapshot(await request(api.listPersonas()));
}

export async function savePersona(payload: PersonaSavePayload): Promise<Persona> {
	return toPersona(
		await request(
			api.savePersona({
				body: {
					id: payload.id,
					name: payload.name,
					soul: payload.soulMarkdown,
					job: payload.job,
					expected_job: payload.expectedJob,
					avatar_token: payload.avatarToken,
					avatar_data_url: payload.avatarDataUrl,
					require_existing: payload.requireExisting
				}
			})
		)
	);
}

export async function installPersona(id: string): Promise<Persona> {
	return toPersona(await request(api.installPersona({ path: { id } })));
}

export async function deletePersona(id: string): Promise<void> {
	await request(api.deletePersona({ path: { id } }));
}

export async function resetPersona(id: string): Promise<void> {
	await request(api.resetPersona({ path: { id } }));
}

export async function getPersonaSoul(id: string): Promise<string> {
	return (await request(api.getPersonaSoul({ path: { id } }))).content;
}

export async function getPersonaAvatar(id: string): Promise<string> {
	return (await request(api.getPersonaAvatar({ path: { id } }))).data_url;
}

export async function patchPersonaPreferences(
	id: string,
	changes: PersonaPreferenceChanges,
	options: { expected?: PersonaPreferenceChanges; importKey?: string } = {}
): Promise<PersonaSnapshot> {
	return toPersonaSnapshot(
		await request(
			api.patchPersonaPreferences({
				path: { id },
				body: {
					changes: fromChanges(changes),
					...(options.expected ? { expected: fromChanges(options.expected) } : {}),
					...(options.importKey ? { import_key: options.importKey } : {})
				}
			})
		)
	);
}

export async function listSoulReviews(): Promise<SoulReview[]> {
	const { reviews } = await request(api.listSoulReviews());
	return reviews.map((r) => ({
		personaId: r.persona_id,
		personaName: r.persona_name,
		proposal: r.proposal
			? {
					reason: r.proposal.reason,
					proposedAt: r.proposal.proposed_at,
					currentContent: r.proposal.current_content,
					proposedContent: r.proposal.proposed_content,
					stale: r.proposal.stale,
					oversized: r.proposal.oversized
				}
			: null,
		history: r.history.map((h) => ({ id: h.id, createdAt: h.created_at }))
	}));
}

export async function approveSoulProposal(id: string): Promise<void> {
	await request(api.approveSoulProposal({ path: { id } }));
}

export async function rejectSoulProposal(id: string): Promise<void> {
	await request(api.rejectSoulProposal({ path: { id } }));
}

export async function restoreSoulHistory(id: string, entryId: string): Promise<void> {
	await request(api.restoreSoulHistory({ path: { id, entryId } }));
}
