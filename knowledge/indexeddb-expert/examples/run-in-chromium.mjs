// Runs idb-examples.js in real Chromium (Playwright) on an http://localhost origin.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright'); // pre-installed globally in this environment
import http from 'node:http'; import fs from 'node:fs';
const js = fs.readFileSync(new URL('./idb-examples.js', import.meta.url), 'utf8');
const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(`<script>${js}</script>`); }).listen(0);
const b = await chromium.launch(); const p = await b.newPage();
await p.goto(`http://localhost:${srv.address().port}/`);
console.log((await p.evaluate(() => runAll())).join('\n'));
await b.close(); srv.close();
