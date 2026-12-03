# Visual fixes for Juno (Sable review, handoff row 58)

- N3: render "Not calibrated"/"Polarity" callouts below `.page-header` (analyze, compare); fix Compare's dead gap and centred "Reference mask:" label.
- N4: wrap chart SVGs in `<div class="chart__scroll">` (Sable adds CSS `min-width: 480px`), so tick labels stay legible at 320/768 px.
- N5: histogram y-axis must extend to a "nice" max above the tallest bar, with that tick labelled.
- After Sable's CSS (B1 .btn wrapping), re-check `document.documentElement.scrollWidth === 320` on every route incl. quant with results — add to E2E.
