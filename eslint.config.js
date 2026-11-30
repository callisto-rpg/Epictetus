// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 callisto-rpg
//
// Based on GNOME Shell 50.1 tools/eslint.config.js
// (SPDX-FileCopyrightText: 2025 Florian Müllner, MIT OR LGPL-2.1-or-later).
// See CREDITS.md.

import {defineConfig} from 'eslint/config';
import gnome from 'eslint-config-gnome';
import prettier from 'eslint-config-prettier';

export default defineConfig([
    {
        ignores: ['build/', 'dist/', 'node_modules/', 'types/'],
    },
    gnome.configs.recommended,
    gnome.configs.jsdoc,
    {
        rules: {
            // Same overrides as GNOME Shell's own config.
            camelcase: ['error', {properties: 'never'}],
            'consistent-return': 'error',
            eqeqeq: ['error', 'smart'],
            'prefer-arrow-callback': 'error',
            'prefer-const': ['error', {destructuring: 'all'}],
            'jsdoc/require-param-description': 'off',
            'jsdoc/require-returns-description': 'off',
            'jsdoc/require-jsdoc': [
                'error',
                {exemptEmptyFunctions: true, publicOnly: {esm: true}},
            ],
        },
    },
    {
        // Shell process: `global` is the Shell.Global singleton.
        files: ['src/extension.js', 'src/core/**', 'src/features/**', 'tests/shell/**'],
        languageOptions: {globals: {global: 'readonly'}},
    },
    {
        // Test steps run one after another on purpose.
        files: ['tests/**'],
        rules: {'no-await-in-loop': 'off'},
    },
    {
        // Prefs run in a separate GTK process: forbid Shell-only modules.
        files: ['src/prefs.js', 'src/prefs/**'],
        rules: {
            'no-restricted-imports': [
                'error',
                {
                    patterns: [
                        {
                            regex: '^gi://(Clutter|Meta|St|Shell|Mtk|Cogl)(\\?|$)',
                            caseSensitive: true,
                            message: 'Shell libraries are not available in prefs.',
                        },
                        {
                            regex: '^resource:///org/gnome/shell/',
                            caseSensitive: true,
                            message: 'Shell modules are not available in prefs.',
                        },
                    ],
                },
            ],
        },
    },
    {
        // Shell process: forbid GTK-side modules.
        files: ['src/extension.js', 'src/core/**', 'src/features/**'],
        rules: {
            'no-restricted-imports': [
                'error',
                {
                    patterns: [
                        {
                            regex: '^gi://(Gtk|Gdk|Adw)(\\?|$)',
                            caseSensitive: true,
                            message: 'GTK must not be imported in the Shell process.',
                        },
                        {
                            regex: '^resource:///org/gnome/Shell/Extensions/',
                            caseSensitive: true,
                            message:
                                'Prefs modules are not available in the Shell process.',
                        },
                    ],
                },
            ],
        },
    },
    // Formatting is Prettier's job; turn off conflicting stylistic rules.
    prettier,
]);
