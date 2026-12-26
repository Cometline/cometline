import { browser } from '$app/env';
import { DEFAULT_PERSONA_ID } from '#lib/personas/builtins.js';
import { publishWindowSync, subscribeWindowSync } from '#lib/window-sync.js';

const STORAGE_KEY = 'cometline.unread-session-output.v1';

type UnreadRecord = { id: string; personaId: string };

function storageAvailable() {
	return typeof localStorage !== 'undefined';
}

function normalizePersonaId(personaId: string | undefined) {
	return personaId?.trim() || '';
}

function readUnreadRecords(): Map<string, string> {
	if (!storageAvailable()) return new Map();
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return new Map();
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) return new Map();
		const records = new Map<string, string>();
		for (const item of parsed) {
			if (typeof item === 'string' && item.trim()) {
				records.set(item, '');
				continue;
			}
			if (!item || typeof item !== 'object') continue;
			const record = item as Partial<UnreadRecord>;
			if (typeof record.id !== 'string' || !record.id.trim()) continue;
			records.set(record.id, normalizePersonaId(record.personaId));
		}
		return records;
	} catch {
		return new Map();
	}
}

function writeUnreadRecords(records: Map<string, string>) {
	if (!storageAvailable()) return;
	if (records.size === 0) {
		localStorage.removeItem(STORAGE_KEY);
		return;
	}
	localStorage.setItem(
		STORAGE_KEY,
		JSON.stringify([...records].map(([id, personaId]) => (personaId ? { id, personaId } : id)))
	);
}

function createUnreadSessionOutputStore() {
	let unreadRecords = $state.raw(readUnreadRecords());
	let sessionPersonas = $state.raw(new Map<string, string>());

	function rememberSessions(sessions: Iterable<{ id: string; persona_id?: string }>) {
		const next = new Map(sessionPersonas);
		let changed = false;
		for (const session of sessions) {
			const id = session.id.trim();
			if (!id) continue;
			const owner = session.persona_id?.trim() || DEFAULT_PERSONA_ID;
			if (next.get(id) === owner) continue;
			next.set(id, owner);
			changed = true;
		}
		if (changed) sessionPersonas = next;
	}

	function personaIdFor(sessionId: string, personaId?: string) {
		return (
			normalizePersonaId(personaId) ||
			sessionPersonas.get(sessionId) ||
			unreadRecords.get(sessionId) ||
			''
		);
	}

	function setUnread(sessionId: string, unread: boolean, broadcast = true, personaId?: string) {
		const id = sessionId.trim();
		if (!id) return;
		const next = new Map(unreadRecords);
		const owner = unread ? personaIdFor(id, personaId) : '';
		if (unread) {
			next.set(id, owner);
		} else {
			next.delete(id);
		}
		if (
			next.size !== unreadRecords.size ||
			next.has(id) !== unreadRecords.has(id) ||
			(unread && next.get(id) !== unreadRecords.get(id))
		) {
			unreadRecords = next;
			writeUnreadRecords(next);
		}
		if (broadcast) {
			publishWindowSync({
				type: 'session-output-unread',
				sessionId: id,
				unread,
				personaId: owner || undefined
			});
		}
	}

	function isUnread(sessionId: string) {
		return unreadRecords.has(sessionId);
	}

	function hasUnreadForPersona(personaId: string) {
		const owner = personaId.trim() || DEFAULT_PERSONA_ID;
		for (const [sessionId, recorded] of unreadRecords) {
			const resolved = recorded || sessionPersonas.get(sessionId) || '';
			if (resolved === owner) return true;
		}
		return false;
	}

	function markUnread(sessionId: string, personaId?: string) {
		setUnread(sessionId, true, true, personaId);
	}

	function markRead(sessionId: string) {
		setUnread(sessionId, false);
	}

	function remove(sessionId: string, broadcast = true) {
		setUnread(sessionId, false, broadcast);
	}

	function prune(sessionIds: Iterable<string>) {
		const valid = new Set(sessionIds);
		for (const id of unreadRecords.keys()) {
			if (!valid.has(id)) remove(id);
		}
	}

	if (browser) {
		subscribeWindowSync((message) => {
			if (message.type === 'session-output-unread') {
				setUnread(message.sessionId, message.unread, false, message.personaId);
			}
		});
	}

	return {
		get unreadSessionIds() {
			return new Set(unreadRecords.keys());
		},
		rememberSessions,
		isUnread,
		hasUnreadForPersona,
		markUnread,
		markRead,
		remove,
		prune
	};
}

export const unreadSessionOutputStore = createUnreadSessionOutputStore();
