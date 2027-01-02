// Splits the settings document between its two owners and builds the patches
// each one accepts.
import type { RuntimeSettings } from '#lib/client/settings.js';
import type { AppSettings, ProviderSettings } from '#lib/types.js';

/** Preferences that belong to this client. */
export type DesktopSettings = Pick<ProviderSettings, 'appearance' | 'shortcuts' | 'app'>;

/** Omitted fields keep their stored values. */
export type DesktopPatch = Partial<Omit<DesktopSettings, 'app'>> & {
	app?: Partial<Omit<AppSettings, 'personas'>>;
};

type Doc = Record<string, unknown>;

const isDoc = (v: unknown): v is Doc => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

export function sameValue(a: unknown, b: unknown): boolean {
	if (a === b) return true;
	if (Array.isArray(a) && Array.isArray(b))
		return a.length === b.length && a.every((item, i) => sameValue(item, b[i]));
	if (isDoc(a) && isDoc(b)) {
		const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
		return [...keys].every((key) => sameValue(a[key], b[key]));
	}
	return false;
}

export function runtimePart(s: ProviderSettings): RuntimeSettings {
	return {
		providers: s.providers,
		defaultProviderId: s.defaultProviderId,
		defaultModelId: s.defaultModelId,
		cometmind: s.cometmind
	};
}

export function desktopPart(s: ProviderSettings): DesktopSettings {
	return { appearance: s.appearance, shortcuts: s.shortcuts, app: s.app };
}

/** Lists CometMind can patch one item at a time. */
const KEYED = new Set(['providers', 'cometmind.mcp.servers']);

function keyedDiff(before: Doc[], after: Doc[]): Doc | undefined {
	const ids = (list: Doc[]) => list.map((item) => String(item.id));
	const old = new Map(before.map((item) => [String(item.id), item]));
	const next = new Set(ids(after));
	const kept = ids(before).filter((id) => next.has(id));
	const order = [...kept, ...ids(after).filter((id) => !old.has(id))];
	// A keyed patch appends new items, so any other order needs the whole list.
	if (!sameValue(order, ids(after)) || next.size !== after.length) return undefined;
	const patch: Doc = {};
	for (const id of old.keys()) if (!next.has(id)) patch[id] = null;
	for (const item of after) {
		const prev = old.get(String(item.id));
		// An imported server replaces whatever was stored under its id.
		if (!prev || item.importToken) patch[String(item.id)] = item;
		else {
			const changes = diff(prev, item, '[]');
			if (Object.keys(changes).length) patch[String(item.id)] = changes;
		}
	}
	return patch;
}

function diff(before: Doc, after: Doc, path: string): Doc {
	const patch: Doc = {};
	for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
		const a = before[key];
		const b = after[key];
		if (sameValue(a, b)) continue;
		const child = path ? `${path}.${key}` : key;
		if (b === undefined) patch[key] = null;
		else if (KEYED.has(child) && Array.isArray(a) && Array.isArray(b))
			patch[key] = keyedDiff(a, b) ?? b;
		else if (isDoc(a) && isDoc(b)) patch[key] = diff(a, b, child);
		else patch[key] = b;
	}
	return patch;
}

/** The merge patch that turns `before` into `after`. */
export function runtimePatch(before: ProviderSettings, after: ProviderSettings): Doc {
	return diff(runtimePart(before), runtimePart(after), '');
}

/** The client preferences a draft save changes. */
export function desktopPatch(before: ProviderSettings, after: ProviderSettings): DesktopPatch {
	const patch: DesktopPatch = {};
	const { heroComposer: _a, ...prev } = before.appearance;
	const { heroComposer: _b, ...next } = after.appearance;
	if (!sameValue(prev, next)) patch.appearance = after.appearance;
	// Every other app field saves outside the draft.
	const key = 'miniWindowInactivityTimeoutMinutes';
	if (before.app[key] !== after.app[key]) patch.app = { [key]: after.app[key] };
	return patch;
}
