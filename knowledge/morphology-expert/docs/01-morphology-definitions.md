# Mathematical morphology
**Sources:** [E] Gonzalez & Woods, *Digital Image Processing*, 4th ed., Pearson 2018, ch. 9 ; [D] OpenCV morphology tutorial https://docs.opencv.org/4.x/d4/d76/tutorial_js_morphological_ops.html ;
[E] Sternberg 1983 doi:10.1109/MC.1983.1654163 ; [E] Borgefors 1986 doi:10.1016/S0734-189X(86)80047-0 .
* Erosion A⊖B = {z | B_z ⊆ A}; dilation A⊕B = {z | (B̂)_z ∩ A ≠ ∅}; duality (A⊖B)ᶜ = Aᶜ⊕B̂.
* Opening = erosion then dilation: removes components that cannot contain B; idempotent. Closing: fills gaps smaller than B.
* Grey-level: erosion = local min, dilation = local max; top-hat I − open(I) isolates bright structures smaller than B.
* Ellipse SE approximates isotropy; square SE biases toward axis-aligned shapes.
* Distance transform: Borgefors chamfer approximations; OpenCV `DIST_L2` with mask 5 is a good approximation, `DIST_MASK_PRECISE` exact.
