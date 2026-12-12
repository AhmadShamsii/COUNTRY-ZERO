import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

/** Preloads the Latin fonts the hero uses, so its text renders in its final fonts without a late swap. */
function preloadHeroFont(): Plugin {
  return {
    name: 'preload-hero-font',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const fonts = Object.keys(ctx.bundle ?? {}).filter((f) => /\/(bungee-latin-400-normal|nunito-latin-wght-normal|dm-sans-latin-wght-normal)-[^/]*\.woff2$/.test(f));
        return fonts.map((f) => ({ tag: 'link', attrs: { rel: 'preload', as: 'font', type: 'font/woff2', href: `${portal ? './' : '/'}${f}`, crossorigin: '' }, injectTo: 'head' as const }));
      },
    },
  };
}

// VITE_PORTAL=crazygames builds the portal zip (see src/lib/portal.ts and docs/portal-build.md): relative paths,
// because the portal serves the game from its own sub-folder.
const portal = process.env.VITE_PORTAL ?? '';

export default defineConfig({
  base: portal ? './' : '/',
  plugins: [react(), tailwindcss(), preloadHeroFont()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { host: '127.0.0.1', port: 5173 },
  preview: { host: '127.0.0.1', port: 4173 },
  build: {
    target: 'es2022',
    outDir: portal ? `dist-${portal}` : 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 1100,
    rollupOptions: {
      output: {
        // Serve the MapLibre worker as .js so every static host sends a JavaScript MIME type.
        assetFileNames: (info) => (info.names?.[0]?.endsWith('.mjs') ? 'assets/[name]-[hash].js' : 'assets/[name]-[hash][extname]'),
        manualChunks(id) {
          if (id.includes('maplibre-gl')) return 'maplibre';
          if (id.includes('@supabase')) return 'supabase';
          if (id.includes('node_modules/react') || id.includes('react-router') || id.includes('scheduler')) return 'react';
        },
      },
    },
  },
});
