import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import colors from 'color-name';
import postcss from 'postcss';
import { parse } from 'svelte/compiler';
import { unstyled } from './lint-styles.mjs';

const root = fileURLToPath(new URL('../src/', import.meta.url));
const baseline = 'scripts/design-baseline.json';
const spec = 'docs/FRONTEND_DESIGN_SYSTEM.md';
const settings = 'lib/features/settings/';
const reserved = /\.(?:settings-[\w-]+|btn(?![\w-])|switch(?![\w-])|toggle-[\w-]+)/;
const paint =
	/^(?:background|border|box-shadow|color|outline|accent-color|appearance|fill|stroke|font|padding)(?:-|$)/;
const literal =
	/#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{3,4})\b|\b(?:rgba?|hsla?|hwb|(?:ok)?l(?:ab|ch))\(\s*[-+.\d][^)]*\)|\bcolor\(\s*(?:srgb|display-p3|rec2020)[^)]*\)|(?<![\w-])[a-z]+(?![\w-])/gi;
const tokens = new Map();
postcss.parse(readFileSync(join(root, 'app.css'), 'utf8')).walkDecls(/^--/, ({ prop, value }) => {
	if (!tokens.has(value)) tokens.set(value, prop);
});

function* elements(node) {
	if (!node || typeof node !== 'object') return;
	if (node.type === 'RegularElement' || node.type === 'Component') yield node;
	for (const [key, child] of Object.entries(node)) {
		if (!['expression', 'attributes', 'metadata', 'loc'].includes(key)) yield* elements(child);
	}
}

export function inspect(file, source) {
	const findings = [];
	const strict = file.startsWith(settings);
	function report(index, rule, detail, help) {
		const line = source.slice(0, index).split('\n').length;
		detail = detail.replace(/\s+/g, ' ').trim();
		const key = `${file} | ${rule} | ${detail}`;
		findings.push({
			key,
			index,
			strict: strict || rule === '@apply',
			message: `src/${file}:${line}: ${rule}: ${detail} — ${help}`
		});
	}
	for (const match of source.matchAll(/@apply\b/g))
		report(
			match.index,
			'@apply',
			match[0],
			'use a shared primitive or var(--token) from app.css'
		);
	if (
		findings.length ||
		file === 'lib/features/workspace/terminal-appearance.ts' ||
		/\.test(?:-helper)?\.ts$/.test(file)
	)
		return findings;
	const controls = new Map();
	function checkPaint(value, offset, context, named = true) {
		for (const { 0: word, index } of value.matchAll(literal)) {
			if (/^[a-z]+$/i.test(word) && !(named && Object.hasOwn(colors, word.toLowerCase())))
				continue;
			const token = tokens.get(
				word.toLowerCase() === 'white' ? '#ffffff' : word.toLowerCase()
			);
			report(
				offset + index,
				'literal color',
				`${context}: ${value}`,
				token
					? `use var(${token})`
					: 'use var(--token) from src/app.css or define the missing color there'
			);
		}
	}
	let css = file.endsWith('.css') ? source : '';
	let start = 0;
	if (file.endsWith('.svelte')) {
		const ast = parse(source, { modern: true });
		css = ast.css?.content.styles ?? '';
		start = ast.css?.content.start ?? 0;
		for (const element of elements(ast.fragment)) {
			const attrs = element.attributes;
			const attr = (name) => attrs.find((a) => a.name === name)?.value?.[0]?.data;
			const toggle =
				attr('type') === 'checkbox' || ['switch', 'checkbox'].includes(attr('role'));
			if (strict && toggle && file !== settings + 'components/SettingsToggle.svelte')
				report(element.start, 'local switch', element.name, 'use SettingsToggle');
			const button =
				element.name === 'button' ||
				attr('role') === 'button' ||
				(element.name === 'input' && ['button', 'submit', 'reset'].includes(attr('type')));
			for (const a of attrs) {
				if (
					a.type === 'StyleDirective' ||
					['style', 'fill', 'stroke', 'color', 'stop-color'].includes(a.name)
				) {
					for (const text of Array.isArray(a.value) ? a.value : [])
						if (text.type === 'Text') checkPaint(text.data, text.start, a.name);
				}
				if (
					!(
						toggle ||
						button ||
						element.name === 'SettingsButton' ||
						element.name === 'SettingsToggle'
					)
				)
					continue;
				const classes =
					a.type === 'ClassDirective'
						? [a.name]
						: a.name === 'class'
							? (source
									.slice(a.start, a.end)
									.slice(5)
									.match(/[\w-]+/g) ?? [])
							: [];
				for (const name of classes)
					controls.set(
						name,
						toggle || element.name === 'SettingsToggle'
							? 'SettingsToggle'
							: 'SettingsButton'
					);
			}
		}
	}
	if (/\.[cm]?[jt]sx?$|\.svelte$|\.html$/.test(file)) {
		const script = source
			.replace(/<style\b[^>]*>[\s\S]*?<\/style>/g, (m) => ' '.repeat(m.length))
			.replace(/^\s*(?:\/\/|\* ).*$/gm, (m) => ' '.repeat(m.length));
		for (const match of script.matchAll(
			/#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{3,4})\b|\b(?:rgba?|hsla?|hwb|(?:ok)?l(?:ab|ch))\(\s*[-+.\d][^)]*\)/gi
		))
			if (!findings.some((f) => f.index === match.index))
				checkPaint(match[0], match.index, 'source', false);
	}
	if (!css) return findings;
	const sheet = postcss.parse(css, { from: file });
	sheet.walkDecls((d) => {
		if ((file === 'app.css' && d.prop.startsWith('--')) || d.prop === 'content') return;
		checkPaint(
			d.value.replace(/url\([^)]*\)/g, (m) => ' '.repeat(m.length)),
			start + d.source.start.offset + d.prop.length + d.raws.between.length,
			`${d.parent.selector} ${d.prop}`,
			paint.test(d.prop) || /color|shadow|filter|^--/.test(d.prop)
		);
	});
	sheet.walkRules((rule) => {
		const offset = start + rule.source.start.offset;
		if (file.endsWith('.svelte') && reserved.test(rule.selector))
			report(
				offset,
				'shared selector',
				rule.selector,
				'use SettingsButton, SettingsToggle, SettingsField or SettingsSection; edit settings-panels.css'
			);
		if (
			[
				'app.css',
				'lib/styles/settings-panels.css',
				'lib/styles/fold-panel.css',
				'lib/styles/chat-bubble.css'
			].includes(file)
		)
			return;
		for (const selector of rule.selectors) {
			const target = selector
				.replace(/:(?:not|has)\([^)]*\)/g, '')
				.split(/\s+|[>+~]/)
				.at(-1);
			let owner = /checkbox|\bswitch\b|toggle-/.test(target)
				? 'SettingsToggle'
				: /\bbutton\b|[-.]btn\b/.test(target)
					? 'SettingsButton'
					: null;
			for (const [, name] of target.matchAll(/\.([\w-]+)/g))
				owner = controls.get(name) ?? owner;
			if (!owner) continue;
			const skin = rule.nodes.filter((d) => d.type === 'decl' && paint.test(d.prop));
			if (skin.length)
				report(
					start + skin[0].source.start.offset,
					'local control',
					`${selector} { ${skin.map((d) => d.prop + ': ' + d.value).join('; ')} }`,
					`use ${owner} or the shared control in the owning stylesheet`
				);
		}
	});
	return findings;
}

export function remaining(findings, allowed) {
	const counts = new Map();
	for (const key of allowed) counts.set(key, (counts.get(key) ?? 0) + 1);
	return findings.filter(({ key, strict }) => {
		if (strict || !counts.get(key)) return true;
		counts.set(key, counts.get(key) - 1);
		return false;
	});
}

function checkBaseline(base, allowed) {
	const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
	const path = `cometline/${baseline}`;
	const previous = git('ls-tree', '--name-only', base, '--', `:(top)${path}`)
		? JSON.parse(git('show', `${base}:${path}`))
		: [];
	const added = remaining(
		allowed.map((key) => ({ key })),
		previous
	);
	if (added.length && !git('diff', '--name-only', base, '--', `:(top)${spec}`)) {
		console.error(
			`${baseline}:${allowed.indexOf(added[0].key) + 2}: new exception; remove it or update ${spec} in this change`
		);
		process.exitCode = 1;
	}
}

export function scan() {
	const files = readdirSync(root, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile())
		.map((entry) => {
			const path = join(entry.parentPath, entry.name);
			return [path.slice(root.length).replaceAll('\\', '/'), readFileSync(path, 'utf8')];
		});
	return [...files.flatMap(([file, source]) => inspect(file, source)), ...unstyled(files)];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const allowed = JSON.parse(readFileSync(baseline, 'utf8'));
	const base = process.env.DESIGN_BASE ?? 'HEAD';
	if (base && !/^0+$/.test(base)) checkBaseline(base, allowed);
	const findings = scan();
	const errors = remaining(findings, allowed);
	for (const error of errors) console.error(error.message);
	if (errors.length) process.exitCode = 1;
	else if (!process.exitCode)
		console.log(`Design system: no new violations (${findings.length} existing).`);
}
