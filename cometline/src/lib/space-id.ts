import type { AppSettings } from './types.js';
import { heroComposerForPersona } from './hero-composer-appearance.js';
import { foreground } from './stores/foreground.svelte.js';

export function activeSpaceId(): string {
	return foreground.id;
}

export function spaceTint(id: string, personas: AppSettings['personas']): string {
	if (id === foreground.id) return 'var(--hero-composer-glow-color)';
	return heroComposerForPersona(id, personas.preferences).glowColor;
}
