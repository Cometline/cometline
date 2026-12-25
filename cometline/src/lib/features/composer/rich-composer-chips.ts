import { mount, unmount } from 'svelte';
import { faviconUrl, domainFromUrl, fileMentionText } from '#lib/markdown/embed.js';
import { pastedTextLabel } from '#lib/features/composer/rich-composer-paste.js';
import { personaAvatarCache } from '#lib/personas/avatar-cache.svelte.js';
import { resolvePersona } from '#lib/personas/index.js';
import { findPersonaChoice, listPersonaChoices, type PersonaChoice } from '#lib/personas/people.js';
import PersonaMark from '#lib/personas/PersonaMark.svelte';
import { settingsStore } from '#lib/stores/settings.svelte.js';

type MountedPersonaMark = ReturnType<typeof mount>;

const personaMarks = new WeakMap<HTMLElement, MountedPersonaMark>();

export function makeChip(url: string): HTMLElement {
	const chip = document.createElement('span');
	chip.className = 'rce-chip';
	chip.contentEditable = 'false';
	chip.dataset.url = url;
	chip.title = `${url} (Cmd/Ctrl+click opens in your browser)`;

	const img = document.createElement('img');
	img.className = 'rce-chip-icon';
	img.src = faviconUrl(url);
	img.alt = '';
	img.width = 14;
	img.height = 14;
	img.addEventListener('error', () => (img.style.visibility = 'hidden'));

	const label = document.createElement('span');
	label.className = 'rce-chip-label';
	label.textContent = domainFromUrl(url);

	chip.appendChild(img);
	chip.appendChild(label);
	return chip;
}

export function makeSkillChip(name: string): HTMLElement {
	const chip = document.createElement('span');
	chip.className = 'rce-chip rce-skill-chip';
	chip.contentEditable = 'false';
	chip.dataset.skillCommand = `/${name}`;
	chip.title = `Use the ${name} skill`;

	const label = document.createElement('span');
	label.className = 'rce-chip-label';
	label.textContent = `/${name}`;
	chip.appendChild(label);
	return chip;
}

export function makeFileChip(path: string): HTMLElement {
	const chip = document.createElement('span');
	chip.className = 'rce-chip rce-file-chip';
	chip.contentEditable = 'false';
	chip.dataset.filePath = path;
	chip.title = path;

	const label = document.createElement('span');
	label.className = 'rce-chip-label';
	label.textContent = fileMentionText(path);
	chip.appendChild(label);
	return chip;
}

export function makeDirChip(path: string): HTMLElement {
	const normalized = path.endsWith('/') ? path : `${path}/`;
	const chip = document.createElement('span');
	chip.className = 'rce-chip rce-dir-chip';
	chip.contentEditable = 'false';
	chip.dataset.filePath = normalized;
	chip.title = normalized;

	const label = document.createElement('span');
	label.className = 'rce-chip-label';
	label.textContent = fileMentionText(normalized);
	chip.appendChild(label);
	return chip;
}

export function currentPersonaChoices(): PersonaChoice[] {
	return listPersonaChoices(settingsStore.settings.app.personas.custom);
}

export function unmountPersonaChips(root: ParentNode) {
	for (const chip of root.querySelectorAll('.rce-persona-chip')) {
		if (!(chip instanceof HTMLElement)) continue;
		const mounted = personaMarks.get(chip);
		if (!mounted) continue;
		unmount(mounted);
		personaMarks.delete(chip);
	}
}

export function makePersonaChip(choice: PersonaChoice): HTMLElement {
	const custom = settingsStore.settings.app.personas.custom;
	const resolved = resolvePersona(choice.id, custom);
	const chip = document.createElement('span');
	chip.className = 'rce-chip rce-persona-chip';
	chip.contentEditable = 'false';
	chip.dataset.personaName = choice.name;
	chip.dataset.personaId = choice.id;
	chip.title = choice.name;
	chip.setAttribute('role', 'img');
	chip.setAttribute('aria-label', choice.name);

	const avatar = document.createElement('span');
	avatar.className = 'rce-chip-icon rce-persona-avatar';
	avatar.setAttribute('aria-hidden', 'true');
	personaMarks.set(
		chip,
		mount(PersonaMark, {
			target: avatar,
			props: {
				avatarSrc: personaAvatarCache.avatarSrcFor(resolved, 96),
				avatarToken: resolved.kind === 'custom' ? resolved.persona.avatarToken : '',
				seed: choice.id,
				animated: false
			}
		})
	);

	const label = document.createElement('span');
	label.className = 'rce-chip-label';
	label.textContent = choice.name;
	chip.append(avatar, label);
	return chip;
}

export function personaChipForLabel(label: string): HTMLElement | null {
	const choice = findPersonaChoice(currentPersonaChoices(), label);
	return choice ? makePersonaChip(choice) : null;
}

export function makePasteChip(text: string): HTMLElement {
	const chip = document.createElement('span');
	chip.className = 'rce-chip rce-paste-chip';
	chip.contentEditable = 'false';
	const labelText = pastedTextLabel(text);
	chip.dataset.pastedText = text;
	chip.title = labelText;
	chip.setAttribute('role', 'img');
	chip.setAttribute('aria-label', labelText);

	const label = document.createElement('span');
	label.className = 'rce-chip-label';
	label.textContent = labelText;
	chip.appendChild(label);
	return chip;
}
