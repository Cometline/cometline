import { switchSpace } from '#lib/actions/switch-space.js';
import { listAllSessions } from '#lib/client/cometmind.js';
import { personaApi } from '#lib/features/settings/persona-api.js';
import { personaEditorBackend } from '#lib/features/settings/persona-editor-backend.js';
import { DEFAULT_PERSONA_ID, isRosterLoaded } from '#lib/personas/roster.js';
import { personaRoster, type PersonaView } from '#lib/personas/roster.svelte.js';
import { settingsStore } from '#lib/stores/settings.svelte.js';

export interface WizardPersona {
	persona: PersonaView;
	included: boolean;
	job: string;
	/** Whether the user may add or leave out this persona here. */
	optional: boolean;
	editable: boolean;
}

const ROSTER_ATTEMPTS = 5;
const ROSTER_RETRY_MS = 1000;

export function createSetupWizardPersonas() {
	const loaded = $derived(isRosterLoaded(settingsStore.settings.app.personas));
	// The placeholder roster shown before CometMind answers cannot be edited.
	let gaveUp = $state(false);
	const canWrite = $derived(loaded && !gaveUp);
	const firstRun = !settingsStore.settings.app.hasCompletedSetup;
	// Only untouched starters from this first run can be left out. Later
	// removals belong in Settings, which warns before deleting chats.
	let removable: readonly string[] | undefined;
	function removableIds() {
		if (!canWrite) return [];
		removable ??= firstRun
			? personaRoster.members
					.filter(({ builtin, canDelete, job }) => canDelete && !job && builtin)
					.map(({ id }) => id)
			: [];
		return removable;
	}
	removableIds();

	/** Loads the roster if it is missing, retrying a few times. Returns a stop function. */
	function awaitRoster() {
		if (loaded) return () => {};
		let stopped = false;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const attempt = async (left: number) => {
			try {
				await settingsStore.refreshPersonas();
			} catch {
				/* retried below */
			}
			if (stopped || loaded) return;
			if (left > 1) timer = setTimeout(() => void attempt(left - 1), ROSTER_RETRY_MS);
			else gaveUp = true;
		};
		void attempt(ROSTER_ATTEMPTS);
		return () => {
			stopped = true;
			clearTimeout(timer);
		};
	}

	const included = $state<Record<string, boolean>>({});
	const jobs = $state<Record<string, string>>({});
	// An older profile can still sit in a space whose persona was never installed.
	const openedId = personaRoster.current.id;
	let chosenId = $state('');

	const people = $derived.by((): WizardPersona[] => {
		const offered = [
			...personaRoster.members,
			...(canWrite ? personaRoster.spaces.filter(({ canInstall }) => canInstall) : [])
		];
		return offered.map((persona) => {
			const installed = !persona.canInstall;
			const optional = canWrite && (!installed || removableIds().includes(persona.id));
			return {
				persona,
				included: optional
					? (included[persona.id] ?? (installed || persona.id === openedId))
					: true,
				job: jobs[persona.id] ?? persona.job,
				optional,
				editable: canWrite && persona.id !== DEFAULT_PERSONA_ID
			};
		});
	});
	const team = $derived(people.filter((person) => person.included));
	const lead = $derived.by(() => {
		const id = chosenId || personaRoster.current.id;
		const person = people.find(({ persona }) => persona.id === id);
		if (!person) return personaRoster.resolveSpace(id);
		return person.included ? person.persona : personaRoster.resolveSpace(DEFAULT_PERSONA_ID);
	});

	function setIncluded(id: string, value: boolean) {
		included[id] = value;
	}

	async function save(person: WizardPersona) {
		const { persona } = person;
		const job = person.job.trim();
		const installed = !persona.canInstall;
		if (installed && (!person.editable || job === persona.job)) return;
		const soul = await personaApi.readSoul(persona.id);
		if (!soul.ok) throw new Error(`Could not read ${persona.name}'s SOUL: ${soul.error}`);
		const result = await personaEditorBackend.saveCustomPersona({
			id: persona.id,
			name: persona.name,
			soulMarkdown: soul.content,
			job,
			...(installed
				? { requireExisting: true, expectedJob: persona.job }
				: { installOnly: true, avatarToken: persona.avatarToken })
		});
		if (!result.ok) throw new Error(`Could not save ${persona.name}: ${result.error}`);
	}

	async function remove({ persona }: WizardPersona) {
		const listed = await listAllSessions(persona.id).catch(() => null);
		if (!listed || listed.sessions.length > 0) {
			included[persona.id] = true;
			throw new Error(
				listed
					? `${persona.name} already has chats. Remove ${persona.name} in Settings → Personas.`
					: `Could not check ${persona.name}'s chats, so ${persona.name} stays on the team.`
			);
		}
		const result = await personaEditorBackend.deleteCustomPersona(persona.id);
		if (!result.ok) throw new Error(`Could not remove ${persona.name}: ${result.error}`);
	}

	/** Writes the drafted team. Safe to retry after a partial failure. */
	async function apply() {
		if (!canWrite) return;
		chosenId = lead.id;
		const drafted = people;
		for (const person of drafted) {
			if (person.included) await save(person);
		}
		for (const person of drafted) {
			if (!person.included && !person.persona.canInstall) await remove(person);
		}
	}

	async function openLead() {
		if (!chosenId) return;
		if (lead.id !== personaRoster.current.id && personaRoster.findMember(lead.id))
			await switchSpace(lead.id);
	}

	return {
		awaitRoster,
		get canWrite() {
			return canWrite;
		},
		get loading() {
			return !loaded && !gaveUp;
		},
		get people() {
			return people;
		},
		get team() {
			return team;
		},
		get lead() {
			return lead;
		},
		get keeper() {
			return personaRoster.resolveSpace(DEFAULT_PERSONA_ID);
		},
		choose(id: string) {
			included[id] = true;
			chosenId = id;
		},
		setIncluded,
		setJob(id: string, job: string) {
			jobs[id] = job;
		},
		apply,
		openLead
	};
}

export type SetupWizardPersonas = ReturnType<typeof createSetupWizardPersonas>;
