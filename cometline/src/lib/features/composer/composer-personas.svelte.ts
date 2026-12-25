import { tick } from 'svelte';
import { createMenuHighlight } from '#lib/features/composer/menu-highlight.svelte.js';
import { filterPersonaChoices, listPersonaChoices } from '#lib/personas/people.js';
import { settingsStore } from '#lib/stores/settings.svelte.js';
import type { ComposerInputRef } from '#lib/features/composer/composer-input-ref.js';

export function createComposerPersonasController(deps: {
	getInput: () => ComposerInputRef | null;
	getMenuRef: () => HTMLDivElement | null;
}) {
	let personaQuery = $state('');
	let personaMenuOpen = $state(false);

	const choices = $derived(
		filterPersonaChoices(
			listPersonaChoices(settingsStore.settings.app.personas.custom),
			settingsStore.settings.app.personaId,
			personaQuery
		)
	);

	const highlight = createMenuHighlight({
		getQuery: () => personaQuery.trim(),
		getOpen: () => personaMenuOpen,
		getCount: () => choices.length
	});

	function closePersonaMenu() {
		personaMenuOpen = false;
		personaQuery = '';
	}

	function onPersonaQuery(payload: { query: string; active: boolean }) {
		if (!payload.active) {
			closePersonaMenu();
			return;
		}
		personaQuery = payload.query;
		personaMenuOpen = true;
		highlight.index = 0;
	}

	async function scrollHighlightedIntoView() {
		await tick();
		const option = deps
			.getMenuRef()
			?.querySelector(`[data-persona-index="${highlight.index}"]`);
		if (option instanceof HTMLElement) option.scrollIntoView({ block: 'nearest' });
	}

	function selectPersona(name: string) {
		deps.getInput()?.insertPersonaTag(name);
		closePersonaMenu();
	}

	function handlePersonaMenuKeydown(e: KeyboardEvent): boolean {
		if (!personaMenuOpen) return false;
		if (e.key === 'Escape') {
			e.preventDefault();
			closePersonaMenu();
			return true;
		}
		if (e.key === 'ArrowDown') {
			e.preventDefault();
			if (choices.length > 0) {
				highlight.index = (highlight.index + 1) % choices.length;
				void scrollHighlightedIntoView();
			}
			return true;
		}
		if (e.key === 'ArrowUp') {
			e.preventDefault();
			if (choices.length > 0) {
				highlight.index = (highlight.index - 1 + choices.length) % choices.length;
				void scrollHighlightedIntoView();
			}
			return true;
		}
		if (e.key === 'Tab' || e.key === 'Enter') {
			const choice = choices[highlight.index];
			if (!choice) {
				if (e.key === 'Tab') {
					e.preventDefault();
					return true;
				}
				return false;
			}
			e.preventDefault();
			selectPersona(choice.name);
			return true;
		}
		return false;
	}

	return {
		get personaMenuOpen() {
			return personaMenuOpen;
		},
		get personaQuery() {
			return personaQuery;
		},
		get personaChoices() {
			return choices;
		},
		get personaHighlight() {
			return highlight.index;
		},
		set personaHighlight(index: number) {
			highlight.index = index;
		},
		onPersonaQuery,
		selectPersona,
		handlePersonaMenuKeydown
	};
}
