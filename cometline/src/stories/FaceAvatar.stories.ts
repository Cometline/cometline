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
