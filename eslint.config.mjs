import js from '@eslint/js';
import globals from 'globals';

export default [
    {
        ignores: ['node_modules/**', 'package/**', 'src/options/options.css', 'src/vendor/**']
    },
    js.configs.recommended,
    {
        rules: {
            curly: ['error', 'multi-line'],
            eqeqeq: ['error', 'always', {null: 'ignore'}],
            'no-unused-vars': ['error', {args: 'none', caughtErrors: 'none'}]
        }
    },
    {
        // The service worker and the options page are ES modules that import each other's helpers
        files: ['src/**/*.js'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            globals: {
                ...globals.browser,
                ...globals.webextensions
            }
        }
    },
    {
        files: ['src/scripts/background.js'],
        languageOptions: {
            globals: globals.serviceworker
        }
    },
    {
        // Node's test runner, as ES modules
        files: ['test/**/*.js'],
        languageOptions: {
            sourceType: 'module',
            globals: globals.node
        }
    },
    {
        // CommonJS, as ext/package.json says, and identical in all four extensions
        files: ['ext/scripts/**/*.js'],
        languageOptions: {
            sourceType: 'commonjs',
            globals: globals.node
        }
    }
];
