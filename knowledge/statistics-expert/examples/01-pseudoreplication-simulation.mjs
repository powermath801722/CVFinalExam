// Example 01 — SYNTHETIC simulation: false-positive rate of a cell-level vs replicate-level Welch test when there is NO true effect.
// 2 groups × 3 biological replicates × 200 cells; replicate random effect SD 1, cell SD 1; 2000 experiments; seeded PRNG.
import { mean, welch, mulberry32 } from './stats-core.mjs';
const r = mulberry32(42), norm = () => Math.sqrt(-2 * Math.log(r() || 1e-12)) * Math.cos(2 * Math.PI * r());
let fpCell = 0, fpRep = 0; const N = 2000;
for (let s = 0; s < N; s++) {
  const g = [0, 1].map(() => [0, 1, 2].map(() => { const re = norm(); return Array.from({ length: 200 }, () => re + norm()); }));
  if (welch(g[0].flat(), g[1].flat()).p < 0.05) fpCell++;
  if (welch(g[0].map(mean), g[1].map(mean)).p < 0.05) fpRep++;
}
console.log(`SYNTHETIC, no true effect, ${N} experiments → false-positive rate: cell-level (n=600/group) ${(100 * fpCell / N).toFixed(1)}% | replicate-level (n=3/group) ${(100 * fpRep / N).toFixed(1)}% | nominal 5%`);
