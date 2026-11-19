# Performance

All numbers below were measured on 2026-11-19 in the build container. None of them come from a real phone, a real network or the deployed site. Run Lighthouse on https://country-zero.pages.dev for field-like numbers.

## Production bundle (`pnpm build`, Vite)

| Chunk | Size | Gzip | Loaded when |
|---|---|---|---|
| `maplibre` | 1,053.2 KB | 290.8 KB | The lobby map or the game map is shown |
| `react` | 323.6 KB | 103.0 KB | Every page |
| `supabase` | 217.0 KB | 56.0 KB | Every page |
| `index` (app shell) | 208.6 KB | 68.0 KB | Every page |
| `PlayPage` | 18.4 KB | | Game screen |
| `HomePage` | 11.8 KB | | Lobby |
| `ResultsPage` | 11.2 KB | | Results |
| `LobbyMap` | 3.0 KB | | Lobby (lazy) |
| CSS | 118.0 KB | 18.9 KB | Every page |
| Generator web worker | 550.8 KB | | Admin generator only |

The whole `dist/` folder is 6.3 MB. Most of that is static data that loads only when used: the map tiles (`public/map/world.pmtiles`, 1.1 MB) and 239 flag SVGs (2.3 MB in total, each requested only when its flag is shown).

## Lobby load (local production build)

Measured with `node scripts/dev/perf.mjs 5`: 5 cold page loads of `vite preview` in headless Chromium (software WebGL, no network or CPU throttling, desktop viewport 1360×860), against the local Supabase stack. Medians:

| Metric | Median |
|---|---|
| First contentful paint | 136 ms |
| Lobby buttons visible (after the session and home data load) | 591 ms |
| Lobby map ready (tiles drawn) | 1,187 ms |
| Resources requested | 18 |
| Decoded resource size | 3.79 MB |

The lobby map is lazy-loaded, so the headline and buttons show before MapLibre arrives. The decoded size includes MapLibre and the map tiles, which the lobby now loads (before the redesign they loaded only on the game screen).

## Choices that affect speed

- MapLibre, the lobby map and each page are separate chunks. The admin area and its generator worker load only for admins.
- Selection changes reach the map as feature-state diffs, without re-rendering React or reloading tiles.
- Map tooltips are written with DOM calls, so hovering never re-renders React.
- The typing animation uses one timer and stops for players who prefer reduced motion.
- Flags are small static SVGs served from the same origin, with long cache headers.

## Not measured

- Real devices, slow networks or CPU throttling.
- The deployed site (Cloudflare Pages and hosted Supabase latency from Pakistan or elsewhere).
- Game-screen frame rate during long games.
- Server load with many players at once.
