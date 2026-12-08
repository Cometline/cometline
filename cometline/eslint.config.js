import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import svelte from 'eslint-plugin-svelte';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

export default [
	js.configs.recommended,
	...tseslint.configs.recommended,
	...svelte.configs['flat/recommended'],
	prettier,
	...svelte.configs['flat/prettier'],
	{
		ignores: [
			'.svelte-kit/',
			'build/',
			'buildResources/',
			'dist/',
			'electron/dist/',
			'node_modules/',
			'pnpm-lock.yaml',
			'static/',
			'storybook-static/',
			'*.config.{js,ts,cjs,mjs}',
			'coverage/'
		]
	},
	{
		files: ['**/*.svelte', '**/*.svelte.ts', '**/*.svelte.js'],
		languageOptions: {
			parserOptions: {
				parser: tseslint.parser,
				extraFileExtensions: ['.svelte'],
				svelteConfig: {
					runes: true
				}
			}
		}
	},
	{
		files: ['**/*.svelte.ts'],
		rules: {
			'svelte/prefer-svelte-reactivity': 'off'
		}
	},
	{
		files: [
			'src/lib/features/workspace/components/FilePreview.svelte',
			'src/lib/features/workspace/components/GitDiffView.svelte',
			'src/lib/features/workspace/components/WorkspacePanel.svelte',
			'src/lib/features/workspace/components/git-changes/GitReviewFileBlock.svelte',
			'src/lib/features/workspace/components/workspace-panel/WorkspacePanelToolbar.svelte',
			'src/lib/features/shell/components/ShellPanelResizer.svelte',
			'src/lib/features/usage/components/UsageStackedArea.svelte'
		],
		rules: {
			// svelte-check warns a11y_no_static_element_interactions here.
			// eslint-plugin-svelte reports the other a11y code and treats that
			// ignore as unused. The compiler warning is the one CI fails on.
			'svelte/no-unused-svelte-ignore': 'off'
		}
	},
	{
		languageOptions: {
			globals: {
				...globals.browser,
				...globals.node
			}
		}
	},
	{
		rules: {
			'@typescript-eslint/no-unused-vars': [
				'error',
				{
					argsIgnorePattern: '^_',
					varsIgnorePattern: '^_',
					caughtErrorsIgnorePattern: '^_'
				}
			],
			'no-undef': 'off'
		}
	}
];
