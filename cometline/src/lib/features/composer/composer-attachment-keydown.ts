export type AttachmentRemoval =
	| { kind: 'image'; id: string }
	| { kind: 'webContext'; index: number }
	| null;

export function nextAttachmentRemoval(
	text: string,
	images: { id?: string }[],
	webContextCount: number
): AttachmentRemoval {
	if (text.trim() !== '') return null;

	for (let i = images.length - 1; i >= 0; i--) {
		const id = images[i]?.id;
		if (id) return { kind: 'image', id };
	}

	if (webContextCount > 0) {
		return { kind: 'webContext', index: webContextCount - 1 };
	}

	return null;
}
