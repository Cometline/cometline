import type { Meta, StoryObj } from '@storybook/svelte';
import FaceAvatarStory from './wrappers/FaceAvatarStory.svelte';

const meta = {
	title: 'Personas/FaceAvatar',
	component: FaceAvatarStory
} satisfies Meta<typeof FaceAvatarStory>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Sheet: Story = { args: { live: false } };
export const Live: Story = { args: { live: true } };

export const Roster: Story = {
	name: 'Roster',
	args: { page: 'roster', live: true },
	parameters: {
		docs: {
			description: {
				story: 'Identify each cobalt silhouette at 128 and 32 px without the labels. Orb should match dev.'
			}
		}
	}
};

export const AllActions: Story = {
	name: 'All actions',
	args: { page: 'actions', live: true },
	parameters: {
		docs: {
			description: {
				story: 'Watch all three rows at 64 and 32 px. Eyes stay clear, and MCP has a steady wrench unlike tools.'
			}
		}
	}
};

export const McpBeforeAfter: Story = {
	name: 'MCP before / after',
	args: { page: 'mcp', live: true },
	parameters: {
		docs: {
			description: {
				story: 'Compare the reconstructed pulsing link strokes with the steady, outline-free wrench. The grip and jaw must read at 32 px.'
			}
		}
	}
};

export const Reference: Story = {
	name: 'Reference',
	args: { page: 'reference', live: true },
	parameters: {
		docs: {
			description: {
				story: 'Compare the original PNGs with the two silhouettes. Look for full curls and short swept spikes, not a separate wig.'
			}
		}
	}
};
