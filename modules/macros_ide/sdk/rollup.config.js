/**
 * @fileoverview Simplified Rollup Configuration for OnlyOffice UI SDK
 * @description Clean, maintainable build configuration with essential formats only
 * @author OnlyOffice UI SDK Team
 * @version 1.0.0
 */

import resolve from '@rollup/plugin-node-resolve';
import commonjs from '@rollup/plugin-commonjs';
import babel from '@rollup/plugin-babel';
import terser from '@rollup/plugin-terser';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const pkg = require('./package.json');

const isProduction = process.env.NODE_ENV === 'production';

// External dependencies (not bundled)
const external = [
    'onlyoffice-api',
    /^core-js/
];

// Common plugins
const commonPlugins = [
    resolve({
        browser: true,
        preferBuiltins: false
    }),
    commonjs(),
    babel({
        babelHelpers: 'bundled',
        exclude: 'node_modules/**',
        presets: [
            ['@babel/preset-env', {
                modules: false,
                targets: {
                    browsers: ['> 1%', 'last 2 versions', 'ie >= 11']
                },
                useBuiltIns: 'usage',
                corejs: 3,
                forceAllTransforms: true // Ensure all transforms are applied for IE11
            }]
        ],
        plugins: [
            // Private class fields transformation for IE11 compatibility
            ['@babel/plugin-proposal-private-property-in-object', { loose: true }],
            ['@babel/plugin-proposal-class-properties', { loose: true }],
            ['@babel/plugin-proposal-private-methods', { loose: true }],
            // Additional IE11 compatibility transforms
            '@babel/plugin-proposal-optional-chaining',
            '@babel/plugin-proposal-nullish-coalescing-operator',
            '@babel/plugin-proposal-logical-assignment-operators',
            '@babel/plugin-transform-arrow-functions',
            '@babel/plugin-transform-block-scoping',
            '@babel/plugin-transform-destructuring',
            '@babel/plugin-transform-for-of',
            '@babel/plugin-transform-spread',
            '@babel/plugin-transform-parameters'
        ]
    })
];

// Production plugins
const productionPlugins = [
    ...commonPlugins,
    terser({
        compress: {
            drop_console: true,
            drop_debugger: true
        },
        format: {
            comments: false
        }
    })
];

const plugins = isProduction ? productionPlugins : commonPlugins;

export default [
    // UMD Build (for browser usage)
    {
        input: 'src/index.js',
        external,
        output: {
            file: 'dist/onlyoffice-ui-sdk.umd.js',
            format: 'umd',
            name: 'OnlyOfficeUISDK',
            globals: {
                'onlyoffice-api': 'Api'
            },
            sourcemap: true
        },
        plugins
    },

    // ES Module Build (for modern bundlers)
    {
        input: 'src/index.js',
        external,
        output: {
            file: 'dist/onlyoffice-ui-sdk.esm.js',
            format: 'es',
            sourcemap: true
        },
        plugins,
        treeshake: {
            moduleSideEffects: false
        }
    },

    // CommonJS Build (for Node.js)
    {
        input: 'src/index.js',
        external,
        output: {
            file: 'dist/onlyoffice-ui-sdk.cjs.js',
            format: 'cjs',
            sourcemap: true,
            exports: 'auto'
        },
        plugins
    }
];