import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// Builds keytouch.me/penny/ (Penny & Pigpool) into ../site/penny with stable file names, because
// the keytouch.me deploy manifest (deploy.json) lists every file by name. Kept separate from the
// Polly build so each game ships its own files and one cannot break the other.
export default defineConfig({
  base: '/',
  build: {
    outDir: resolve(__dirname, '../site'),
    emptyOutDir: false,
    target: 'es2020',
    // three.js is one ~500 kB chunk (about 130 kB gzipped), loaded after the title screen.
    chunkSizeWarningLimit: 600,
    assetsDir: 'penny/assets',
    rollupOptions: {
      input: { penny: resolve(__dirname, 'penny/index.html') },
      output: {
        manualChunks: { three: ['three'] },
        entryFileNames: 'penny/assets/[name].js',
        chunkFileNames: 'penny/assets/[name].js',
        assetFileNames: 'penny/assets/[name][extname]',
      },
    },
  },
});
