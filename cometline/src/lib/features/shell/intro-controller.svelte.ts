import { prefersReducedMotion } from '#lib/features/chat/first-turn-flight.js';
import {
	BUILTIN_PERSONAS,
	personaAvatarToken,
	resolvePersona,
	type ResolvedPersona
} from '#lib/personas/index.js';
import { personaAvatarCache } from '#lib/personas/avatar-cache.svelte.js';
import { resolveAvatarToken } from '#lib/personas/face-token.js';
import { listPersonaChoices } from '#lib/personas/people.js';
import { settingsStore } from '#lib/stores/settings.svelte.js';
import { shellStore } from '#lib/stores/shell.svelte.js';
import {
	INTRO_BEATS,
	INTRO_EXIT_MS,
	INTRO_STILL_MS,
	introAccent,
	introCast,
	introPose,
	introStage,
	type IntroCastMember,
	type IntroExit,
	type IntroSpot
} from './intro-timeline';

export const INTRO_BACKDROP_SRC = '/intro/visual-comet.jpg';
const BACKDROP_WAIT_MS = 400;

export type IntroActor = IntroCastMember & {
	persona: ResolvedPersona;
	avatarToken: string;
	image: boolean;
};

function spotOf(element: Element | null | undefined): IntroSpot | undefined {
	if (!element) return undefined;
	const box = element.getBoundingClientRect();
	const x = box.left + box.width / 2;
	const y = box.top + box.height / 2;
	if (box.width <= 0 || x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight)
		return undefined;
	return { x, y, size: box.width };
}

function landingSpot(actor: IntroActor): Element | null | undefined {
	if (actor.role === 'lead') return document.querySelector('.empty-state .avatar');
	if (!actor.installed) return undefined;
	return Array.from(document.querySelectorAll<HTMLElement>('[data-space-id]')).find(
		(element) => element.dataset.spaceId === actor.id
	);
}

export function createIntroController() {
	const { personaId, personas } = settingsStore.settings.app;
	const custom = personas.custom;
	const cast: IntroActor[] = introCast(
		resolvePersona(personaId, custom).id,
		listPersonaChoices(custom).map(({ id }) => id),
		BUILTIN_PERSONAS.map(({ id }) => id)
	).map((member) => {
		const persona = resolvePersona(member.id, custom);
		const avatarToken = personaAvatarToken(persona, custom);
		const image = resolveAvatarToken(avatarToken, member.id).kind === 'image';
		return { ...member, persona, avatarToken, image };
	});
	const lead = cast[cast.length - 1];
	const still = prefersReducedMotion();

	let now = $state(still ? INTRO_BEATS.still : 0);
	let exit = $state.raw<IntroExit | undefined>();
	let stage = $state.raw(introStage(window.innerWidth, window.innerHeight));
	let frame = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let done = false;
	let disposed = false;
	const covered: HTMLElement[] = [];

	function run(onFrame: (elapsed: number) => boolean) {
		const start = performance.now();
		const tick = (time: number) => {
			if (onFrame(Math.max(0, time - start))) frame = requestAnimationFrame(tick);
		};
		frame = requestAnimationFrame(tick);
	}

	function finish() {
		if (done) return;
		done = true;
		cancelAnimationFrame(frame);
		clearTimeout(timer);
		void settingsStore.savePreferences({ hasSeenIntro: true }).catch(() => {});
		if (still) {
			shellStore.closeIntro();
			return;
		}
		const targets: IntroExit['targets'] = {};
		for (const actor of now < INTRO_BEATS.land ? [] : cast) {
			if (introPose(actor.role, now, stage).opacity === 0) continue;
			const element = landingSpot(actor);
			const spot = spotOf(element);
			if (!spot || !(element instanceof HTMLElement)) continue;
			targets[actor.role] = spot;
			// Keep the real avatar hidden until its flying copy arrives.
			element.style.visibility = 'hidden';
			covered.push(element);
		}
		exit = { elapsed: 0, targets };
		run((elapsed) => {
			exit = { elapsed: Math.min(elapsed, INTRO_EXIT_MS), targets };
			return elapsed < INTRO_EXIT_MS;
		});
		timer = setTimeout(() => {
			uncover();
			shellStore.closeIntro();
		}, INTRO_EXIT_MS);
	}

	function uncover() {
		for (const element of covered.splice(0)) element.style.visibility = '';
	}

	function play() {
		if (done || disposed) return;
		clearTimeout(timer);
		run((elapsed) => {
			now = Math.min(elapsed, INTRO_BEATS.total);
			if (elapsed < INTRO_BEATS.total) return true;
			finish();
			return false;
		});
	}

	function start() {
		const resize = () => {
			stage = introStage(window.innerWidth, window.innerHeight);
		};
		window.addEventListener('resize', resize);
		if (still) timer = setTimeout(finish, INTRO_STILL_MS);
		else {
			const backdrop = new Image();
			backdrop.src = INTRO_BACKDROP_SRC;
			let started = false;
			const begin = () => {
				if (started) return;
				started = true;
				play();
			};
			timer = setTimeout(begin, BACKDROP_WAIT_MS);
			backdrop.decode?.().then(begin, begin);
		}
		return () => {
			disposed = true;
			uncover();
			cancelAnimationFrame(frame);
			clearTimeout(timer);
			window.removeEventListener('resize', resize);
		};
	}

	function onKey(event: KeyboardEvent) {
		if (event.key !== 'Escape' && event.key !== 'Enter' && event.key !== ' ') return;
		event.preventDefault();
		finish();
	}

	return {
		cast,
		still,
		accent: introAccent(lead.avatarToken, lead.id),
		avatarSrc: (actor: IntroActor) => personaAvatarCache.avatarSrcFor(actor.persona),
		get now() {
			return now;
		},
		get exit() {
			return exit;
		},
		get stage() {
			return stage;
		},
		start,
		finish,
		onKey
	};
}
