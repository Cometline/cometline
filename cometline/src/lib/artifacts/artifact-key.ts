/** Content identity of an artifact; tool call ids change on transcript reload. */
export function artifactKey({ title, html }: { title: string; html: string }) {
	// FNV-1a keeps keys small; documents can be up to 256 KiB.
	let hash = 0x811c9dc5;
	const text = `${title.length}:${title}${html}`;
	for (let i = 0; i < text.length; i++) {
		hash ^= text.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193);
	}
	return `${text.length}:${hash >>> 0}`;
}
