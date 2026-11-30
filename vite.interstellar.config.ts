import { defineConfig } from 'vite';

/**
 * Separate build for the Interstellar résumé (interstellar.html).
 * The main site uses vite-plugin-singlefile (single entry only), so this page gets its own
 * config. It writes into the same dist/ folder WITHOUT emptying it, so `npm run build`
 * produces both pages and the existing GitHub Pages workflow deploys them together.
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
