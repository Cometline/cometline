import type { AppearanceSettings, HeroComposerAppearance } from '#lib/types.js';

export interface HeroComposerPreset {
	id: HeroComposerPresetId;
	label: string;
	appearance: HeroComposerAppearance;
}

export type HeroComposerPresetId = 'clay' | 'blue' | 'rose';
export type HeroComposerPresetSelection = HeroComposerPresetId | 'custom';

export const HERO_COMPOSER_PRESET_CLAY: HeroComposerAppearance = {
	presetId: 'clay',
	glowColor: '#935353',
	ringColor: '#727374'
};

export const HERO_COMPOSER_PRESET_ROSE: HeroComposerAppearance = {
	presetId: 'rose',
	glowColor: '#f43f5e',
	ringColor: '#fb7185'
};

export const HERO_COMPOSER_PRESET_BLUE: HeroComposerAppearance = {
	presetId: 'blue',
	glowColor: '#64b6f4',
	ringColor: '#4a9de8'
};

export const HERO_COMPOSER_PRESETS: HeroComposerPreset[] = [
	{ id: 'clay', label: 'Clay', appearance: HERO_COMPOSER_PRESET_CLAY },
	{ id: 'blue', label: 'Blue', appearance: HERO_COMPOSER_PRESET_BLUE },
	{ id: 'rose', label: 'Rose', appearance: HERO_COMPOSER_PRESET_ROSE }
];

export const DEFAULT_HERO_COMPOSER_APPEARANCE: HeroComposerAppearance = {
	...HERO_COMPOSER_PRESET_CLAY
};

export function cloneHeroComposerAppearance(
	appearance: HeroComposerAppearance
): HeroComposerAppearance {
	return {
		...appearance,
		customPreset: appearance.customPreset ? { ...appearance.customPreset } : undefined
	};
}

export function defaultHeroComposerForPersona(id: string): HeroComposerAppearance {
	return cloneHeroComposerAppearance(
		id === 'souma' ? HERO_COMPOSER_PRESET_BLUE : DEFAULT_HERO_COMPOSER_APPEARANCE
	);
}

export function cloneHeroComposerByPersona(
	map: Record<string, HeroComposerAppearance> | undefined
): Record<string, HeroComposerAppearance> {
	const next: Record<string, HeroComposerAppearance> = {};
	for (const [id, appearance] of Object.entries(map ?? {})) {
		next[id] = cloneHeroComposerAppearance(appearance);
	}
	return next;
}

export function heroComposerForPersona(
	id: string,
	appearance: Pick<AppearanceSettings, 'heroComposerByPersona'>
): HeroComposerAppearance {
	const stored = appearance.heroComposerByPersona?.[id];
	return stored
		? normalizeHeroComposerAppearance(stored)
		: defaultHeroComposerForPersona(id);
}

export function saveHeroComposerForPersona(
	appearance: AppearanceSettings,
	personaId: string
): AppearanceSettings {
	const heroComposer = normalizeHeroComposerAppearance(appearance.heroComposer);
	return {
		...appearance,
		heroComposer,
		heroComposerByPersona: {
			...cloneHeroComposerByPersona(appearance.heroComposerByPersona),
			[personaId]: cloneHeroComposerAppearance(heroComposer)
		}
	};
}

export function appearanceAfterPersonaChange(
	appearance: AppearanceSettings,
	fromId: string,
	toId: string
): AppearanceSettings {
	const saved = saveHeroComposerForPersona(appearance, fromId);
	return {
		...saved,
		heroComposer: cloneHeroComposerAppearance(heroComposerForPersona(toId, saved))
	};
}

const HEX_COLOR = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function normalizeHexColor(value: string | undefined, fallback: string): string {
	if (!value) return fallback;
	const trimmed = value.trim();
	if (!HEX_COLOR.test(trimmed)) return fallback;
	if (trimmed.length === 4) {
		const [, r, g, b] = trimmed;
		return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
	}
	return trimmed.toLowerCase();
}

function presetAppearanceFor(id: HeroComposerPresetId): HeroComposerAppearance {
	return (
		HERO_COMPOSER_PRESETS.find((preset) => preset.id === id)?.appearance ??
		HERO_COMPOSER_PRESET_CLAY
	);
}

function presetIdFromValue(value: unknown): HeroComposerPresetSelection | undefined {
	if (value === 'clay' || value === 'blue' || value === 'rose' || value === 'custom')
		return value;
	return undefined;
}

function normalizeCustomPreset(
	appearance: Partial<HeroComposerAppearance> | undefined
): HeroComposerAppearance['customPreset'] | undefined {
	if (!appearance?.customPreset) return undefined;
	return {
		glowColor: normalizeHexColor(
			appearance.customPreset.glowColor,
			DEFAULT_HERO_COMPOSER_APPEARANCE.glowColor
		),
		ringColor: normalizeHexColor(
			appearance.customPreset.ringColor,
			DEFAULT_HERO_COMPOSER_APPEARANCE.ringColor
		)
	};
}

export function normalizeHeroComposerAppearance(
	appearance: Partial<HeroComposerAppearance> | undefined
): HeroComposerAppearance {
	const legacyColors = {
		glowColor: normalizeHexColor(
			appearance?.glowColor,
			DEFAULT_HERO_COMPOSER_APPEARANCE.glowColor
		),
		ringColor: normalizeHexColor(
			appearance?.ringColor,
			DEFAULT_HERO_COMPOSER_APPEARANCE.ringColor
		)
	};
	const matchedPreset = HERO_COMPOSER_PRESETS.find(
		(preset) =>
			legacyColors.glowColor === preset.appearance.glowColor &&
			legacyColors.ringColor === preset.appearance.ringColor
	)?.id;
	const customPreset =
		normalizeCustomPreset(appearance) ?? (matchedPreset ? undefined : legacyColors);
	const presetId = presetIdFromValue(appearance?.presetId) ?? matchedPreset ?? 'clay';
	if (presetId === 'custom') {
		const custom = customPreset ?? legacyColors;
		return { presetId: 'custom', ...custom, customPreset: custom };
	}
	const preset = presetAppearanceFor(presetId);
	return { ...preset, customPreset };
}

export function matchHeroComposerPreset(
	appearance: HeroComposerAppearance
): HeroComposerPresetSelection {
	const normalized = normalizeHeroComposerAppearance(appearance);
	return normalized.presetId;
}

export function hexToRgba(hex: string, alpha: number): string {
	const normalized = normalizeHexColor(hex, DEFAULT_HERO_COMPOSER_APPEARANCE.glowColor);
	const r = Number.parseInt(normalized.slice(1, 3), 16);
	const g = Number.parseInt(normalized.slice(3, 5), 16);
	const b = Number.parseInt(normalized.slice(5, 7), 16);
	return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function heroComposerCssVars(appearance: HeroComposerAppearance): Record<string, string> {
	const colors = normalizeHeroComposerAppearance(appearance);
	return {
		'--hero-composer-glow-color': colors.glowColor,
		'--hero-composer-glow-strong': hexToRgba(colors.glowColor, 0.52),
		'--hero-composer-glow-soft': hexToRgba(colors.glowColor, 0.24),
		'--hero-composer-glow-ring': hexToRgba(colors.glowColor, 0.14),
		'--hero-composer-ring': hexToRgba(colors.ringColor, 0.24),
		'--pane-focus-border': hexToRgba(colors.ringColor, 0.42),
		'--pane-focus-glow': hexToRgba(colors.glowColor, 0.06),
		'--user-bubble-bg': `color-mix(in srgb, ${colors.glowColor} 70%, #1f2933)`,
		'--user-bubble-shadow': hexToRgba(colors.glowColor, 0.22)
	};
}

export function heroComposerCssVarStyle(appearance: HeroComposerAppearance): string {
	return Object.entries(heroComposerCssVars(appearance))
		.map(([key, value]) => `${key}: ${value}`)
		.join('; ');
}
