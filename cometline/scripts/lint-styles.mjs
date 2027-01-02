import { posix } from 'node:path';
import postcss from 'postcss';
import { parse } from 'svelte/compiler';

const fixture = /^stories\/|[hH]arness\.svelte$/;
const shaping =
	/^(?:background|border|box-shadow|color|font|padding|display|position|width|height|min-width|min-height|inset|appearance)/;
const state = /:(?:hover|active|focus|focus-visible|focus-within|disabled|checked)\b/;
const skipped = new Set(['expression', 'attributes', 'metadata', 'loc', 'test', 'key', 'context']);

function split(text, separator) {
	const out = [];
	let depth = 0;
	let current = '';
	for (const char of text) {
		if (char === '(' || char === '[') depth++;
		if (char === ')' || char === ']') depth--;
		if (depth === 0 && separator.test(char)) {
			if (current.trim()) out.push(current.trim());
			current = '';
		} else current += char;
	}
	if (current.trim()) out.push(current.trim());
	return out;
}

function functions(text, replace) {
	let out = '';
	for (let i = 0; i < text.length; i++) {
		const match = /^:([\w-]+)\(/.exec(text.slice(i));
		if (!match) {
			out += text[i];
			continue;
		}
		let depth = 1;
		let end = i + match[0].length;
		for (; depth && end < text.length; end++) {
			if (text[end] === '(') depth++;
			if (text[end] === ')') depth--;
		}
		out += replace(match[1], text.slice(i + match[0].length, end - 1));
		i = end - 1;
	}
	return out;
}

function compound(text) {
	const any = [];
	const bare = functions(text, (name, inner) => {
		if (name === 'is' || name === 'where') any.push(split(inner, /,/).map(compound));
		return '';
	}).replace(/\[[^\]]*\]/g, '');
	return {
		tag: /^[a-z][\w-]*/i.exec(bare)?.[0],
		classes: [...bare.matchAll(/\.([\w-]+)/g)].map((m) => m[1]),
		any
	};
}

const named = (c) => c.classes.length > 0 || c.any.some((list) => list.some(named));

function matches(c, element) {
	if (c.tag && c.tag !== element.tag) return false;
	if (!c.classes.every((name) => element.classes.has(name))) return false;
	return c.any.every((list) => list.some((option) => matches(option, element)));
}

function rules(css, scoped) {
	const found = [];
	postcss.parse(css).walkRules((rule) => {
		if (rule.parent.type === 'atrule' && /keyframes$/.test(rule.parent.name)) return;
		if (!rule.nodes.some((d) => d.type === 'decl' && shaping.test(d.prop))) return;
		for (const selector of rule.selectors) {
			if (/::/.test(selector) || /[+~]/.test(selector.replace(/\[[^\]]*\]/g, ''))) continue;
			const parts = split(selector.replace(/\s*>\s*/g, ' '), /\s/);
			const last = parts.at(-1);
			const global = !scoped || /^:global\(.*\)$/.test(last);
			const plain = parts.map((part) =>
				functions(part, (name, inner) => (name === 'global' ? inner : `:${name}(${inner})`))
			);
			const resting = functions(plain.join(' '), (name, inner) =>
				name === 'not' || name === 'has' ? '' : `:${name}(${inner})`
			);
			if (state.test(resting)) continue;
			const chain = plain.map(compound);
			const target = chain.pop();
			if (!named(target) && (target.tag !== 'button' || (global && !chain.some(named))))
				continue;
			found.push({ target, chain, global });
		}
	});
	return found;
}

function expressionClasses(node, out) {
	const words = (text) => text.split(/\s+/).filter(Boolean);
	switch (node?.type) {
		case 'Literal':
			if (typeof node.value === 'string') out.fixed.push(...words(node.value));
			return;
		case 'TemplateLiteral':
			for (const quasi of node.quasis) out.fixed.push(...words(quasi.value.cooked));
			for (const inner of node.expressions) expressionClasses(inner, out);
			return;
		case 'ConditionalExpression': {
			const inner = { fixed: [], optional: [], dynamic: false };
			expressionClasses(node.consequent, inner);
			expressionClasses(node.alternate, inner);
			out.optional.push(...inner.fixed, ...inner.optional);
			out.dynamic ||= inner.dynamic;
			return;
		}
		case 'LogicalExpression': {
			const inner = { fixed: [], optional: [], dynamic: false };
			if (node.operator !== '&&') expressionClasses(node.left, inner);
			expressionClasses(node.right, inner);
			out.optional.push(...inner.fixed, ...inner.optional);
			out.dynamic ||= inner.dynamic;
			return;
		}
		case 'ArrayExpression':
			for (const inner of node.elements) expressionClasses(inner, out);
			return;
		case 'ObjectExpression':
			for (const { key } of node.properties)
				if (key) out.optional.push(key.name ?? key.value);
			return;
		default:
			out.dynamic = true;
	}
}

function elementClasses(node) {
	const out = { fixed: [], optional: [], dynamic: false };
	for (const attr of node.attributes ?? []) {
		if (attr.type === 'ClassDirective') out.optional.push(attr.name);
		if (attr.type === 'SpreadAttribute') out.dynamic = true;
		if (attr.type !== 'Attribute' || attr.name !== 'class') continue;
		const parts = Array.isArray(attr.value) ? attr.value : [attr.value];
		parts.forEach((part, i) => {
			if (part.type !== 'Text') return expressionClasses(part.expression, out);
			let text = part.data;
			if (i > 0) text = text.replace(/^\S+/, '');
			if (i < parts.length - 1) text = text.replace(/\S+$/, '');
			out.fixed.push(...text.split(/\s+/).filter(Boolean));
		});
	}
	return out;
}

function* nodes(node) {
	if (!node || typeof node !== 'object') return;
	if (node.type) yield node;
	for (const [key, child] of Object.entries(node)) if (!skipped.has(key)) yield* nodes(child);
}

function component(file, source) {
	const ast = parse(source, { modern: true });
	const imports = new Map();
	for (const [, name, path] of source.matchAll(
		/import\s+(\w+)\s+from\s+['"]([^'"]+\.svelte)['"]/g
	))
		imports.set(
			name,
			path.startsWith('#lib/')
				? 'lib/' + path.slice(5)
				: posix.join(posix.dirname(file), path)
		);
	const snippets = new Map();
	for (const node of nodes(ast.fragment))
		if (node.type === 'SnippetBlock') snippets.set(node.expression.name, node);
	const elements = [];
	const placed = new Set();
	function visit(node, parent, open) {
		if (!node || typeof node !== 'object') return;
		if (node.type === 'SnippetBlock') return;
		if (node.type === 'RenderTag') {
			const callee = node.expression.callee;
			const name = callee?.name ?? callee?.callee?.name;
			const snippet = snippets.get(name);
			if (!snippet && parent) parent.slot = true;
			if (snippet && !open.includes(name)) {
				placed.add(name);
				visit(snippet.body, parent, [...open, name]);
			}
			return;
		}
		if (node.type === 'RegularElement' || node.type === 'Component') {
			const { fixed, optional, dynamic } = elementClasses(node);
			const element = {
				tag: node.name,
				fixed,
				classes: new Set([...fixed, ...optional]),
				dynamic,
				parent,
				start: node.start,
				child: node.type === 'Component',
				target: imports.get(node.name)
			};
			elements.push(element);
			for (const inner of node.fragment.nodes) {
				if (inner.type !== 'SnippetBlock') visit(inner, element, open);
				else {
					placed.add(inner.expression.name);
					visit(inner.body, element, open);
				}
			}
			return;
		}
		for (const [key, child] of Object.entries(node))
			if (!skipped.has(key)) visit(child, parent, open);
	}
	visit(ast.fragment, null, []);
	for (const [name, snippet] of snippets)
		if (!placed.has(name)) visit(snippet.body, null, [name]);
	return { file, source, elements, rules: rules(ast.css?.content.styles ?? '', true) };
}

function ancestors(element) {
	const list = [];
	for (let up = element.parent; up; up = up.parent) list.push(up, ...(up.frame ?? []));
	return list;
}

// Elements of a wrapper component that enclose the children it renders.
function frame(owner) {
	return new Set(owner.elements.filter((e) => e.slot).flatMap((e) => [e, ...ancestors(e)]));
}

export function unstyled(files) {
	const shared = [];
	const components = new Map();
	for (const [file, source] of files) {
		if (file.endsWith('.css')) shared.push(...rules(source, false));
		else if (file.endsWith('.svelte') && !fixture.test(file))
			components.set(file, component(file, source));
	}
	const hosts = new Map();
	const host = (target, entry) => hosts.set(target, [...(hosts.get(target) ?? []), entry]);
	for (const owner of components.values()) owner.frame = frame(owner);
	for (const owner of components.values()) {
		shared.push(...owner.rules.filter((rule) => rule.global));
		for (const element of owner.elements) {
			if (!element.target) continue;
			element.frame = components.get(element.target)?.frame;
			host(element.target, { file: owner.file, around: ancestors(element) });
		}
		if (!owner.file.startsWith('routes/')) continue;
		for (const [file, layout] of components)
			if (
				file.endsWith('/+layout.svelte') &&
				file !== owner.file &&
				owner.file.startsWith(posix.dirname(file) + '/')
			)
				host(owner.file, { file, around: [...layout.frame] });
	}
	const outside = new Map();
	function outer(file) {
		if (outside.has(file)) return outside.get(file);
		const list = [];
		outside.set(file, list);
		const seen = new Set();
		for (const entry of hosts.get(file) ?? [])
			for (const up of [...entry.around, ...outer(entry.file)]) seen.add(up);
		list.push(...seen);
		return list;
	}
	const findings = [];
	const reported = new Set();
	for (const { file, source, elements, rules: local } of components.values()) {
		const candidates = [...local.filter((rule) => !rule.global), ...shared];
		for (const element of elements) {
			if (element.child || element.tag !== 'button') continue;
			if (element.dynamic && !element.fixed.length) continue;
			const inner = ancestors(element);
			const styled = candidates.some(
				({ target, chain, global }) =>
					matches(target, element) &&
					chain.every((link) => {
						if (global && !named(link)) return true;
						const fits = (up) => matches(link, up);
						return inner.some(fits) || (global && outer(file).some(fits));
					})
			);
			if (styled || reported.has(file + element.start)) continue;
			reported.add(file + element.start);
			const line = source.slice(0, element.start).split('\n').length;
			const detail = element.fixed.length ? '.' + element.fixed.join('.') : 'button';
			findings.push({
				key: `${file} | unstyled control | ${detail}`,
				index: element.start,
				strict: true,
				message: `src/${file}:${line}: unstyled control: ${detail} — no stylesheet reaches this button; use SettingsButton or a shared control class`
			});
		}
	}
	return findings;
}
