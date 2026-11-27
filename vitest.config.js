import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globalSetup: './tests/replicaSet.js',
    testTimeout: 30000,
    hookTimeout: 30000,
    coverage: {
      include: [
        'app.js',
        'server.js',
        '{config,controllers,middlewares,models,routes,utils,validations}/**/*.js',
      ],
    },
  },
});
