import { defineConfig } from 'vite';

/**
 * Separate build for the Interstellar résumé (interstellar.html).
 * Writes the two space experiences into the existing dist/ folder without clearing the
 * main site, so the GitHub Pages workflow deploys all three pages together.
 */
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    assetsDir: 'interstellar-assets',
    target: 'es2020',
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      input: { interstellar: 'interstellar.html', ringworld: 'ringworld.html' },
    },
  },
  server: {
    host: '0.0.0.0',
    allowedHosts: true,
  },
  preview: {
    host: '0.0.0.0',
    allowedHosts: true,
  },
});
