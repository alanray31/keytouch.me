import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

// Builds keytouch.me/polly/ into ../site/polly with stable file names, because the
// keytouch.me deploy manifest (deploy.json) lists every file by name.
export default defineConfig({
  base: '/',
  build: {
    outDir: resolve(__dirname, '../site'),
    emptyOutDir: false,
    target: 'es2020',
    assetsDir: 'polly/assets',
    rollupOptions: {
      input: { polly: resolve(__dirname, 'polly/index.html') },
      output: {
        manualChunks: { three: ['three'] },
        entryFileNames: 'polly/assets/[name].js',
        chunkFileNames: 'polly/assets/[name].js',
        assetFileNames: 'polly/assets/[name][extname]',
      },
    },
  },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
