import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import eslintConfigPrettier from 'eslint-config-prettier';
import tseslint from 'typescript-eslint';

const forbiddenDataPatterns = [
  '../**/core/**',
  '../**/core',
  '../**/game/**',
  '../**/game',
  '../**/render/**',
  '../**/render',
  '../**/assets/**',
  '../**/assets',
  '../**/ui/**',
  '../**/ui',
  '**/src/core/**',
  '**/src/game/**',
  '**/src/render/**',
  '**/src/assets/**',
  '**/src/ui/**',
  '@babylonjs/*',
  'react',
  'react/*',
  'react-dom',
  'react-dom/*',
  'zustand',
  'zustand/*',
];

const forbiddenCorePatterns = [
  '../**/game/**',
  '../**/game',
  '../**/render/**',
  '../**/render',
  '../**/assets/**',
  '../**/assets',
  '../**/ui/**',
  '../**/ui',
  '**/src/game/**',
  '**/src/render/**',
  '**/src/assets/**',
  '**/src/ui/**',
  '@babylonjs/*',
  'react',
  'react/*',
  'react-dom',
  'react-dom/*',
  'zustand',
  'zustand/*',
];

const forbiddenGamePatterns = [
  '../**/render/**',
  '../**/render',
  '../**/assets/**',
  '../**/assets',
  '../**/ui/**',
  '../**/ui',
  '**/src/render/**',
  '**/src/assets/**',
  '**/src/ui/**',
  '@babylonjs/*',
  'react',
  'react/*',
  'react-dom',
  'react-dom/*',
  'zustand',
  'zustand/*',
];

const forbiddenAssetsPatterns = [
  '../**/game/**',
  '../**/game',
  '../**/render/**',
  '../**/render',
  '../**/ui/**',
  '../**/ui',
  '**/src/game/**',
  '**/src/render/**',
  '**/src/ui/**',
  '@babylonjs/havok',
  'react',
  'react/*',
  'react-dom',
  'react-dom/*',
  'zustand',
  'zustand/*',
];

const forbiddenRenderPatterns = [
  '../**/ui/**',
  '../**/ui',
  '**/src/ui/**',
  'react',
  'react/*',
  'react-dom',
  'react-dom/*',
  'zustand',
  'zustand/*',
];

const forbiddenUiPatterns = [
  '../**/render/**',
  '../**/render',
  '../**/assets/**',
  '../**/assets',
  '**/src/render/**',
  '**/src/assets/**',
  '@babylonjs/*',
];

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      'playwright-report/**',
      'test-results/**',
      'evidence/**',
      'media/**',
      'public/**',
      'art/**',
      'docs/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2023,
      globals: {
        ...globals.browser,
        ...globals.node,
      },
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['src/ui/**/*.{ts,tsx}', 'src/main.tsx'],
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
    },
  },
  {
    files: ['src/data/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: forbiddenDataPatterns,
              message: 'src/data/** must remain pure data/types with zero runtime layer imports.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/core/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: forbiddenCorePatterns,
              message:
                'src/core/** must not import game, render, assets, ui, react, zustand, or @babylonjs/*.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/game/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: forbiddenGamePatterns,
              message:
                'src/game/** must remain pure simulation (only src/core/** and src/data/** allowed).',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/assets/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: forbiddenAssetsPatterns,
              message: 'src/assets/** must not import game, render, ui, react, zustand, or havok.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/render/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: forbiddenRenderPatterns,
              message: 'src/render/** must not import src/ui/**, react, react-dom, or zustand.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/ui/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: forbiddenUiPatterns,
              message: 'src/ui/** must not import @babylonjs/*, src/render/**, or src/assets/**.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.{js,mjs,cjs}'],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: {
        ...globals.node,
      },
    },
  },
  eslintConfigPrettier,
);
