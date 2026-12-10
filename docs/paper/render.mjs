// Render docs/paper/paper.html to MicroScope-paper.pdf (Letter, margins from the page CSS). Usage: node docs/paper/render.mjs
import { createRequire } from 'node:module'; import { fileURLToPath, pathToFileURL } from 'node:url'; import path from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');
const dir = path.dirname(fileURLToPath(import.meta.url));
const b = await chromium.launch(); const p = await b.newPage();
await p.goto(pathToFileURL(path.join(dir, 'paper.html')).href); await p.waitForLoadState('networkidle');
await p.pdf({ path: path.join(dir, 'MicroScope-paper.pdf'), format: 'Letter', preferCSSPageSize: true, printBackground: true });
await b.close(); console.log('wrote', path.join(dir, 'MicroScope-paper.pdf'));
