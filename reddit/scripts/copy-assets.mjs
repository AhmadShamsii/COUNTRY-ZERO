#!/usr/bin/env node
/** Copies the map tiles and flags the game screen needs from the website's public/ folder into reddit/public/. */
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const from = (p) => fileURLToPath(new URL(`../../public/${p}`, import.meta.url));
const to = (p) => fileURLToPath(new URL(`../public/${p}`, import.meta.url));
rmSync(to(''), { recursive: true, force: true });
mkdirSync(to(''), { recursive: true });
for (const p of ['map', 'flags']) cpSync(from(p), to(p), { recursive: true });
console.log('copied map/ and flags/ into reddit/public/');
