import { defineConfig, normalizePath, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import { devvit } from '@devvit/start/vite';
import { fileURLToPath } from 'node:url';

// A portal build of the game (src/lib/portal.ts): no share links, sign-in or links to kliminate.com.
process.env.VITE_PORTAL = 'reddit';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// The Reddit app reuses kliminate.com's game code from ../src. Every package is resolved from reddit/node_modules
// (dedupe), so `npm install` here is all the app needs, and React is never loaded twice.
const shared = [
  'react', 'react-dom', 'react-router-dom', 'react-i18next', 'i18next', 'i18next-browser-languagedetector', 'zustand', 'zod', 'clsx',
  'maplibre-gl', 'pmtiles', '@tanstack/react-query', '@tanstack/react-virtual', '@radix-ui/react-dialog', '@radix-ui/react-collapsible',
  '@radix-ui/react-dropdown-menu', '@radix-ui/react-tabs', '@radix-ui/react-tooltip', '@fontsource/bungee', '@fontsource-variable/dm-sans',
  '@fontsource-variable/nunito',
];

/** Reddit posts can only call the app's own server: the shared game's Supabase client is swapped for /api/rpc calls. */
function swapSupabase(): Plugin {
  // normalizePath: on Windows fileURLToPath gives C:\\...\\supabase.ts while Vite ids use C:/.../supabase.ts.
  const real = normalizePath(here('../src/lib/supabase.ts')).toLowerCase();
  const stub = normalizePath(here('./src/client/stubs/supabase.ts'));
  return {
    name: 'kliminate-swap-supabase',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (!/(^|\/)supabase$/.test(source) || source.startsWith('@supabase')) return null;
      const r = await this.resolve(source, importer, { ...options, skipSelf: true });
      return r && normalizePath(r.id).toLowerCase() === real ? stub : null;
    },
  };
}

export default defineConfig({
  base: './',
  resolve: {
    dedupe: shared,
    alias: [
      // One sprite image instead of ~200 separate flag files (Reddit's asset host made them load slowly).
      { find: /^@\/components\/Flag$/, replacement: here('./src/client/stubs/Flag.tsx') },
      { find: /^@\//, replacement: here('../src/') },
    ],
  },
  plugins: [
    swapSupabase(),
    react(),
    tailwind(),
    devvit({
      // Serve MapLibre's worker as .js so it always gets a JavaScript MIME type (as kliminate.com does).
      client: { build: { rollupOptions: { output: { assetFileNames: (info: { names?: string[] }) => (info.names?.[0]?.endsWith('.mjs') ? '[name].js' : '[name][extname]') } } } },
    }),
  ],
});
