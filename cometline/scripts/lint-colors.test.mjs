import assert from 'node:assert/strict';
import test from 'node:test';
import { inspect, remaining } from './lint-colors.mjs';
import { unstyled } from './lint-styles.mjs';

const panel = 'lib/features/settings/components/Example.svelte';
const chat = 'lib/features/chat/Example.svelte';

test('settings and @apply cannot be grandfathered', () => {
	for (const [file, source, help] of [
		[
			panel,
			'<button class="save">Save</button>\n<style>\n.save:hover { background: var(--accent) }\n</style>',
			':3: local control: .save:hover'
		],
		[panel, '<input type="checkbox" class="check" />', 'SettingsToggle'],
		[panel, '<div role="switch" class="custom"></div>', 'SettingsToggle'],
		[panel, '<style>.label { color: #0066cc }</style>', 'var(--accent)'],
		[panel, '<div style:color="rebeccapurple"></div>', 'app.css'],
		['lib/sample.ts', 'const css = `@apply p-2`', '@apply'],
		['app.css', '.thing { @apply flex; }', '@apply']
	]) {
		const found = inspect(file, source);
		assert.ok(
			found.some((f) => f.message.includes(help)),
			source
		);
		assert.deepEqual(
			remaining(
				found,
				found.map((f) => f.key)
			),
			found
		);
	}
});

test('reserved selectors are checked even in :global or a selector list', () => {
	for (const name of ['btn', 'settings-row', 'switch', 'toggle-knob']) {
		assert.match(
			inspect(panel, `<style>.a, :global(.${name}) { display:grid }</style>`)[0].message,
			/shared selector/
		);
	}
});

test('outside Settings an exemption covers one occurrence at the same path, not a new copy', () => {
	const rule = '.x { color: rgba(1, 2, 3, .4) }';
	const once = inspect(chat, `<style>${rule}</style>`);
	assert.equal(once.length, 1);
	const allowed = [once[0].key];
	assert.equal(remaining(inspect(chat, `<style>\n${rule}</style>`), allowed).length, 0);
	const duplicate = remaining(inspect(chat, `<style>${rule}\n${rule}</style>`), allowed);
	assert.equal(duplicate.length, 1);
	assert.ok(duplicate[0].message.includes(`${chat}:2:`));
	assert.equal(
		remaining(inspect('routes/other.svelte', `<style>${rule}</style>`), allowed).length,
		1
	);
	assert.equal(remaining([], allowed).length, 0);
	assert.match(
		inspect(chat, '<button class="foo">Go</button><style>.foo{border:0}</style>')[0].message,
		/SettingsButton/
	);
});

test('layout, token definitions, terminal presets and selector-like strings are not copies', () => {
	assert.deepEqual(
		inspect(
			panel,
			'<SettingsButton class="save">Go</SettingsButton><style>.save{display:flex;gap:var(--space-4)} .note{color:var(--accent);content:".btn"}</style>'
		),
		[]
	);
	assert.deepEqual(inspect('app.css', ':root{--accent:#0066cc}'), []);
	assert.deepEqual(
		inspect('lib/features/workspace/terminal-appearance.ts', "const preset = '#000'"),
		[]
	);
});

test('a button whose styles were removed fails', () => {
	const sheet = [
		'app.css',
		'.page button { cursor: pointer } .page button:focus-visible { outline: none } .action.secondary { padding: 1px } .page .row > button { border: 0 }'
	];
	const host = [
		'lib/Host.svelte',
		'<script>import Row from \'./Row.svelte\'; import Menu from \'./Menu.svelte\';</script>\n<div class="page"><Row /><Menu><button class="item">Go</button></Menu></div>'
	];
	const menu = [
		'lib/Menu.svelte',
		'<div class="menu">{@render children()}</div><style>.menu :global(.item) { color: inherit }</style>'
	];
	const check = (markup) =>
		unstyled([sheet, host, menu, ['lib/Row.svelte', markup]]).map((f) => f.message);
	assert.deepEqual(
		check(
			'<SettingsButton>Go</SettingsButton><button class="action secondary">Go</button><div class="row"><button>Go</button></div><button class={[\'own\', { on }]}>Go</button><style>.own { padding: 0 }</style>'
		),
		[]
	);
	assert.match(
		check('<div class="page">\n<button class="secondary">Go</button></div>')[0],
		/Row\.svelte:2: unstyled control: \.secondary — .*SettingsButton/
	);
	assert.match(check('<button>Go</button>')[0], /unstyled control: button/);
	assert.match(
		check(
			'<button class="secondary" class:hidden={on}>Go</button><style>.hidden { visibility: hidden }</style>'
		)[0],
		/\.secondary/
	);
});
