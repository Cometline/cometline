/**
 * Rich URL embed chips. A bare URL in a message is rendered as a compact inline
 * chip: a favicon (from Google's favicon service) plus a label (the site title
 * when known, otherwise the domain). No page scraping is performed here — only
 * the hostname and a favicon URL are derived from the link itself.
 */

function escapeHtml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

export function isHttpUrl(url: string): boolean {
	try {
		const parsed = new URL(url);
		return parsed.protocol === 'http:' || parsed.protocol === 'https:';
	} catch {
		return false;
	}
}

export function domainFromUrl(url: string): string {
	try {
		const host = new URL(url).hostname;
		return host.replace(/^www\./i, '');
	} catch {
		return url;
	}
}

export function faviconUrl(url: string): string {
	const domain = domainFromUrl(url);
	return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=32`;
}

export function buildEmbedChip(url: string, label?: string): string {
	const safe = isHttpUrl(url);
	const text = (label?.trim() || domainFromUrl(url)) ?? url;
	const escapedLabel = escapeHtml(text);
	const escapedUrl = escapeHtml(url);
	const icon = escapeHtml(faviconUrl(url));
	const hrefAttr = safe ? ` href="${escapedUrl}"` : '';

	return (
		`<a${hrefAttr} class="link-embed" data-embed-url="${escapedUrl}" title="${escapedUrl} (Cmd/Ctrl+click opens in your browser)">` +
		`<img class="link-embed-icon" src="${icon}" alt="" width="14" height="14" loading="lazy" />` +
		`<span class="link-embed-label">${escapedLabel}</span>` +
		`</a>`
	);
}

const BARE_URL_GLOBAL = /https?:\/\/[^\s<]+/g;

const URL_TRAILING_PUNCTUATION = /[.,;:!?)\]}'"]+$/;

const FILE_MENTION_GLOBAL = /(?<![A-Za-z0-9_])@([A-Za-z0-9_][A-Za-z0-9_./-]*)/g;

const RUNTIME_WIKI_MENTION_GLOBAL =
	/(?<![A-Za-z0-9_])@runtime\/wiki\/[A-Za-z0-9_][A-Za-z0-9_./-]*/g;

const SKILL_MENTION_GLOBAL = /(^|\s)\/([\w-]+)(?=\s|$|[.,;:!?)\]}'"])/g;

export function fileLabelFromPath(relativePath: string): string {
	const parts = relativePath.split(/[/\\]/).filter(Boolean);
	return parts[parts.length - 1] || relativePath;
}

export function fileMentionText(path: string): string {
	const trimmed = path.trim();
	return trimmed.startsWith('@') ? trimmed : `@${trimmed}`;
}

export function canonicalFileMentionPath(path: string): string {
	const trimmed = path.trim();
	if (trimmed.startsWith('@runtime/wiki/')) return trimmed;
	if (trimmed.startsWith('runtime/wiki/')) return `@${trimmed}`;
	return trimmed.startsWith('@') ? trimmed.slice(1) : trimmed;
}

export function buildFileEmbedChip(relativePath: string, displayLabel?: string): string {
	const canonical = canonicalFileMentionPath(relativePath);
	const escapedPath = escapeHtml(canonical);
	const display =
		displayLabel?.trim() ||
		(canonical.startsWith('@runtime/wiki/') || canonical.startsWith('runtime/wiki/')
			? fileMentionText(canonical)
			: `@${fileLabelFromPath(canonical)}`);
	const label = escapeHtml(display);
	return (
		`<span class="file-embed" role="button" tabindex="0" data-file-path="${escapedPath}" title="${escapedPath}">` +
		`<span class="file-embed-label">${label}</span>` +
		`</span>`
	);
}

export function buildBrokenWikilinkChip(label: string): string {
	const text = label.trim() || 'missing';
	const escaped = escapeHtml(text);
	return (
		`<span class="file-embed file-embed-broken" title="Missing wiki page: ${escaped}">` +
		`<span class="file-embed-label">${escaped}</span>` +
		`</span>`
	);
}

export function linkifyRuntimeWikiMentions(source: string): string {
	if (!source.includes('@runtime/wiki/')) return source;
	return source.replace(RUNTIME_WIKI_MENTION_GLOBAL, (match) => buildFileEmbedChip(match));
}

/** Visual-only skill chip for user messages (mirrors composer skill chips). */
export function buildSkillEmbedChip(skillName: string): string {
	const escaped = escapeHtml(skillName);
	return (
		`<span class="skill-embed" data-skill-name="${escaped}" title="/${escaped} skill">` +
		`<span class="skill-embed-label">/${escaped}</span>` +
		`</span>`
	);
}

export type UserTextTokenMatch =
	| { index: number; length: number; type: 'url'; url: string; urlSuffix: string }
	| { index: number; length: number; type: 'file'; path: string }
	| { index: number; length: number; type: 'skill'; name: string; leading: string };

export function findNextUserTextToken(source: string, from: number): UserTextTokenMatch | null {
	let best: UserTextTokenMatch | null = null;

	const consider = (candidate: UserTextTokenMatch) => {
		if (candidate.index < from) return;
		if (!best || candidate.index < best.index) best = candidate;
	};

	const urlRe = /https?:\/\/[^\s<]+/g;
	urlRe.lastIndex = from;
	const urlMatch = urlRe.exec(source);
	if (urlMatch) {
		let url = urlMatch[0];
		const trailing = URL_TRAILING_PUNCTUATION.exec(url);
		const urlSuffix = trailing ? trailing[0] : '';
		if (urlSuffix) url = url.slice(0, url.length - urlSuffix.length);
		if (url && isHttpUrl(url)) {
			consider({
				index: urlMatch.index,
				length: urlMatch[0].length,
				type: 'url',
				url,
				urlSuffix
			});
		}
	}

	FILE_MENTION_GLOBAL.lastIndex = from;
	const fileMatch = FILE_MENTION_GLOBAL.exec(source);
	if (fileMatch) {
		consider({
			index: fileMatch.index,
			length: fileMatch[0].length,
			type: 'file',
			path: canonicalFileMentionPath(fileMatch[0])
		});
	}

	SKILL_MENTION_GLOBAL.lastIndex = from;
	const skillMatch = SKILL_MENTION_GLOBAL.exec(source);
	if (skillMatch) {
		consider({
			index: skillMatch.index,
			length: skillMatch[0].length,
			type: 'skill',
			name: skillMatch[2],
			leading: skillMatch[1]
		});
	}

	return best;
}

export function extractUrls(text: string): string[] {
	if (!text) return [];
	const seen = new Set<string>();
	const out: string[] = [];
	for (const match of text.matchAll(BARE_URL_GLOBAL)) {
		let url = match[0];
		const trailing = URL_TRAILING_PUNCTUATION.exec(url);
		if (trailing) url = url.slice(0, url.length - trailing[0].length);
		if (!url || !isHttpUrl(url) || seen.has(url)) continue;
		seen.add(url);
		out.push(url);
	}
	return out;
}
