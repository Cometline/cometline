import { describe, expect, it } from 'vitest';
import {
	flattenSessionsInSidebarOrder,
	groupSessionsByWorkspace,
	layoutSessionsForSidebar,
	partitionPinnedSessions,
	sortSessionsByRecency
} from '#lib/sessions/group-by-workspace.js';
import type { Session } from '#lib/types.js';

function session(id: string, workspacePath: string, updatedAt: number, pinned = false): Session {
	return {
		id,
		workspace_id: `ws-${workspacePath}`,
		workspace_path: workspacePath,
		title: id,
		model_id: 'm',
		provider_id: 'p',
		status: 'active',
		origin: 'user',
		token_usage: {
			input_tokens: 0,
			output_tokens: 0,
			cache_read: 0,
			cache_write: 0
		},
		pinned,
		agent_mode: 'auto',
		running: false,
		created_at: updatedAt,
		updated_at: updatedAt
	};
}

describe('flattenSessionsInSidebarOrder', () => {
	it('walks committed workspace sessions before other workspaces', () => {
		const sessions = [
			session('b1', '/ws-b', 90),
			session('a1', '/ws-a', 100),
			session('a2', '/ws-a', 80),
			session('c1', '/ws-c', 70)
		];

		const flat = flattenSessionsInSidebarOrder(sessions, '/ws-a');

		expect(flat.map((item) => item.id)).toEqual(['a1', 'a2', 'b1', 'c1']);
		expect(groupSessionsByWorkspace(sessions, '/ws-a').map((g) => g.workspacePath)).toEqual([
			'/ws-a',
			'/ws-b',
			'/ws-c'
		]);
	});
});

describe('groupSessionsByWorkspace', () => {
	it('keeps a registered path with no sessions, count 0, and the active path first', () => {
		const sessions = [session('busy', '/ws-busy', 80)];

		const groups = groupSessionsByWorkspace(sessions, '/ws-active', [
			'/ws-empty',
			'/ws-busy',
			'/ws-active'
		]);

		expect(groups.map((group) => group.workspacePath)).toEqual([
			'/ws-active',
			'/ws-busy',
			'/ws-empty'
		]);
		expect(groups[0].sessions).toEqual([]);
		expect(groups[2].sessions).toEqual([]);
		expect(groups.map((group) => group.sessions.length)).toEqual([0, 1, 0]);
	});

	it('keeps an empty active workspace first, then non-empty groups, then empty groups by label', () => {
		const sessions = [session('busy', '/work/zeta', 10)];

		const groups = groupSessionsByWorkspace(sessions, '/work/active', [
			'/work/mango',
			'/work/active',
			'/work/apple'
		]);

		expect(groups.map((group) => group.label)).toEqual(['active', 'zeta', 'apple', 'mango']);
		expect(groups[0].sessions).toEqual([]);
	});

	it('sorts empty groups after groups that have sessions, by path label', () => {
		const sessions = [session('busy', '/work/zeta', 10)];

		const groups = groupSessionsByWorkspace(sessions, '', ['/work/mango', '/work/apple']);

		expect(groups.map((group) => group.label)).toEqual(['zeta', 'apple', 'mango']);
	});

	it('keeps a pinned-only workspace as an empty group but not deletable', () => {
		const sessions = [session('pinned-only', '/ws-empty', 40, true)];

		const layout = layoutSessionsForSidebar(sessions, '/ws-empty', false, ['/ws-empty']);

		expect(layout.pinnedSessions.map((item) => item.id)).toEqual(['pinned-only']);
		expect(layout.workspaceGroups).toEqual([
			expect.objectContaining({
				workspacePath: '/ws-empty',
				sessions: [],
				canDelete: false
			})
		]);
	});

	it('keeps a pinned-only workspace not deletable when search hides that pin', () => {
		const pinned = session('pinned-only', '/ws-empty', 40, true);

		const layout = layoutSessionsForSidebar([], '/ws-empty', false, ['/ws-empty'], [pinned]);

		expect(layout.workspaceGroups).toEqual([
			expect.objectContaining({
				workspacePath: '/ws-empty',
				sessions: [],
				canDelete: false
			})
		]);
	});

	it('keeps a Discord-only workspace not deletable', () => {
		const discord = session('discord-only', '/ws-empty', 40);
		discord.gateway = { platform: 'discord', channel_id: '123', thread_id: '' };

		const layout = layoutSessionsForSidebar([discord], '/ws-empty', false, ['/ws-empty']);

		expect(layout.discordSessions.map((item) => item.id)).toEqual(['discord-only']);
		expect(layout.workspaceGroups).toEqual([
			expect.objectContaining({
				workspacePath: '/ws-empty',
				sessions: [],
				canDelete: false
			})
		]);
	});

	it('keeps a Discord-only workspace not deletable when search hides that session', () => {
		const discord = session('discord-only', '/ws-empty', 40);
		discord.gateway = { platform: 'discord', channel_id: '123', thread_id: '' };

		const layout = layoutSessionsForSidebar([], '/ws-empty', false, ['/ws-empty'], [discord]);

		expect(layout.workspaceGroups).toEqual([
			expect.objectContaining({
				workspacePath: '/ws-empty',
				sessions: [],
				canDelete: false
			})
		]);
	});

	it('marks a registered workspace with no sessions as deletable', () => {
		const layout = layoutSessionsForSidebar([], '/ws-empty', false, ['/ws-empty']);

		expect(layout.workspaceGroups).toEqual([
			expect.objectContaining({
				workspacePath: '/ws-empty',
				sessions: [],
				canDelete: true
			})
		]);
	});
});

describe('sortSessionsByRecency', () => {
	it('sorts sessions by updated_at descending', () => {
		const sessions = [
			session('older', '/ws-a', 50),
			session('recent', '/ws-a', 100),
			session('middle', '/ws-a', 80)
		];

		expect(sortSessionsByRecency(sessions).map((item) => item.id)).toEqual([
			'recent',
			'middle',
			'older'
		]);
	});
});

describe('partitionPinnedSessions', () => {
	it('splits pinned and unpinned while preserving order within each list', () => {
		const sessions = [
			session('pinned-a', '/ws-a', 50, true),
			session('unpinned', '/ws-a', 100),
			session('pinned-b', '/ws-a', 40, true)
		];

		expect(partitionPinnedSessions(sessions)).toEqual({
			pinned: [sessions[0], sessions[2]],
			unpinned: [sessions[1]]
		});
	});
});

describe('layoutSessionsForSidebar', () => {
	it('keeps pinned sessions in a global section and removes them from workspace groups', () => {
		const sessions = [
			session('recent', '/ws-a', 100),
			session('pinned-a', '/ws-a', 50, true),
			session('pinned-b', '/ws-b', 60, true),
			session('b1', '/ws-b', 90)
		];

		const layout = layoutSessionsForSidebar(sessions, '/ws-a');

		expect(layout.pinnedSessions.map((item) => item.id)).toEqual(['pinned-b', 'pinned-a']);
		expect(layout.workspaceGroups.map((group) => group.workspacePath)).toEqual([
			'/ws-a',
			'/ws-b'
		]);
		expect(layout.workspaceGroups[0].sessions.map((item) => item.id)).toEqual(['recent']);
		expect(layout.workspaceGroups[1].sessions.map((item) => item.id)).toEqual(['b1']);
	});

	it('partitions Discord gateway sessions into a bottom group when inactive', () => {
		const desktop = session('desktop', '/ws-a', 100);
		const discord = session('discord-1', '/ws-a', 90);
		discord.gateway = { platform: 'discord', channel_id: '123', thread_id: '' };

		const layout = layoutSessionsForSidebar([desktop, discord], '/ws-a', false);

		expect(layout.discordFirst).toBe(false);
		expect(layout.workspaceGroups[0].sessions.map((item) => item.id)).toEqual(['desktop']);
		expect(layout.discordSessions.map((item) => item.id)).toEqual(['discord-1']);
	});

	it('places Discord gateway sessions first when active', () => {
		const desktop = session('desktop', '/ws-a', 100);
		const discord = session('discord-1', '/ws-a', 90);
		discord.gateway = { platform: 'discord', channel_id: '123', thread_id: '' };

		const layout = layoutSessionsForSidebar([desktop, discord], '/ws-a', true);

		expect(layout.discordFirst).toBe(true);
	});

	it('orders Discord before workspace groups in keyboard navigation when active', () => {
		const desktop = session('desktop', '/ws-a', 100);
		const discord = session('discord-1', '/ws-a', 90);
		discord.gateway = { platform: 'discord', channel_id: '123', thread_id: '' };

		const flat = flattenSessionsInSidebarOrder([desktop, discord], '/ws-a', true);
		expect(flat.map((item) => item.id)).toEqual(['discord-1', 'desktop']);
	});

	it('orders Discord after workspace groups in keyboard navigation when inactive', () => {
		const desktop = session('desktop', '/ws-a', 100);
		const discord = session('discord-1', '/ws-a', 90);
		discord.gateway = { platform: 'discord', channel_id: '123', thread_id: '' };

		const flat = flattenSessionsInSidebarOrder([desktop, discord], '/ws-a', false);
		expect(flat.map((item) => item.id)).toEqual(['desktop', 'discord-1']);
	});
});

describe('pinned sidebar order', () => {
	it('puts the global pinned section before workspace groups for keyboard navigation', () => {
		const sessions = [
			session('recent', '/ws-a', 100),
			session('pinned', '/ws-a', 50, true),
			session('b1', '/ws-b', 90)
		];

		const flat = flattenSessionsInSidebarOrder(sessions, '/ws-a');
		expect(flat.map((item) => item.id)).toEqual(['pinned', 'recent', 'b1']);
	});
});
