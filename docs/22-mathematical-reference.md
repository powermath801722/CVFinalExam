# 22 — Mathematical reference

## Filtering
* Gaussian: `G_σ(x,y) = (1/2πσ²) exp(−(x²+y²)/2σ²)`; kernel size ≈ `2⌈3σ⌉+1`.
* Laplacian: `∇²I = ∂²I/∂x² + ∂²I/∂y²`; 3×3 kernel `[[0,1,0],[1,−4,1],[0,1,0]]`.
* Bilateral: `I'(p) = (1/W) Σ_q G_σs(‖p−q‖) G_σr(|I_p − I_q|) I_q`.

## Histograms
* Equalisation `T(k) = round((L−1) Σ_{j≤k} p_j)`.
* CLAHE clip: excess above `β = clip · (tile pixels / L)` redistributed uniformly.

## Thresholds
* Otsu `σ_B²(T) = ω0(T) ω1(T) [μ0(T) − μ1(T)]²`.
* Adaptive `T(x) = Σ w(u) I(x+u) − C` over window W.
* Sauvola `T = m [1 + k (s/R − 1)]`, R = 128.

## Morphology (set A, structuring element B)
* Erosion `A ⊖ B = {z | B_z ⊆ A}`; dilation `A ⊕ B = {z | (B̂)_z ∩ A ≠ ∅}`.
* Opening `A ∘ B = (A ⊖ B) ⊕ B`; closing `A • B = (A ⊕ B) ⊖ B`.
* White top-hat `I − (I ∘ B)`.

## Distance transform
`D(p) = min_{q ∈ background} ‖p − q‖₂` (exact Euclidean for mask 5 approximations, Borgefors 1986).

## Moments
`m_pq = Σ x^p y^q I(x,y)`; centroid `(x̄,ȳ) = (m10/m00, m01/m00)`; central `μ_pq = Σ (x−x̄)^p (y−ȳ)^q I`;
covariance `C = [[μ20, μ11],[μ11, μ02]] / μ00`; eigenvalues `λ1,2 = (a+c)/2 ± √(((a−c)/2)² + b²)`.

## Shape descriptors
Equivalent diameter `√(4A/π)`; circularity `4πA/P²`; solidity `A/A_hull`; extent `A/(w h)`;
aspect ratio `√(λ1/λ2)`; eccentricity `√(1 − λ2/λ1)`.

## Validation
Dice `2|P∩G|/(|P|+|G|)`; IoU `|P∩G|/|P∪G|`; `Dice = 2J/(1+J)`; precision `TP/(TP+FP)`; recall `TP/(TP+FN)`;
F1 `2PR/(P+R)`; DSB AP(τ) `TP/(TP+FP+FN)`, score = mean over τ ∈ {0.50,…,0.95}.
Uniqueness: if IoU(g,p) > 0.5 and IoU(g,p') > 0.5 then |p∩p'| > 0 — impossible for disjoint p, p' ⇒ unique matching.

## Statistics
Mean `x̄`, sample SD `s = √(Σ(x−x̄)²/(n−1))`, SEM `s/√n`; CI `x̄ ± t_{1−α/2,n−1} s/√n`.
Welch `t = (x̄1−x̄2)/√(s1²/n1 + s2²/n2)`, df (Welch–Satterthwaite) `(s1²/n1+s2²/n2)² / [(s1²/n1)²/(n1−1) + (s2²/n2)²/(n2−1)]`.
Cohen's d `(x̄1−x̄2)/s_p`, `s_p = √(((n1−1)s1²+(n2−1)s2²)/(n1+n2−2))`; Hedges' g `d·(1 − 3/(4(n1+n2)−9))`.
Mann–Whitney `U1 = R1 − n1(n1+1)/2`; normal approx `z = (U − n1n2/2)/√(n1n2(n1+n2+1)/12)`.
Holm: sort p ascending, reject while `p_(i) ≤ α/(m−i+1)`.
Freedman–Diaconis bin width `2·IQR·n^(−1/3)`. Robust σ `1.4826·MAD`.
Clark–Evans `R = r̄_obs / (0.5/√ρ)`.
