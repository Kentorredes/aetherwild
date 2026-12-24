import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { port: 5173, strictPort: false },
  build: {
    chunkSizeWarningLimit: 1600,
    target: 'es2022',
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.js'],
  },
});
