# Edge Lab / "How this page computes" / connectivity status: CSS class contract (Sable)

Status: STABLE. Class names below will not change; Sable only adds rules to the section "20. MASTERCLASS ADDITIONS" at the end of
`css/app.css`. Juno builds the markup. Rules for markup:

* No inline `style` attributes (CSP `style-src 'self'`). Dynamic values go through CSSOM: `el.style.setProperty('--pos', '40%')`.
* Build DOM with `createElement` / `textContent` (never `innerHTML` with user data).
* Status is never colour-only: every state has a word or glyph in the text (rules below add a glyph where noted).
* Existing classes are reused where possible: `.card`, `.card__header`, `.card__title`, `.card__subtitle`, `.btn*`, `.field*`,
  `.slider`, `.slider-field`, `.callout*`, `.badge*`, `.status-pill*`, `.cluster`, `.stack`, `.grid*`, `.empty`.

## 1. Edge Lab (`#/edges[/:imageId]`)

```
<section class="edge-lab">                                  grid: main column + controls column (stacks < 1024 px)
  <div class="edge-lab__main stack">
    <section class="card" aria-labelledby="pipe-h">
      <header class="card__header"><h2 class="card__title" id="pipe-h">Pipeline</h2>
        <span class="pipe__total">Total <output>12.4 ms</output></span></header>

      <ol class="pipe" aria-label="Edge pipeline, 5 steps">     horizontal strip; wraps to a vertical list < 760 px
        <li class="pipe__step is-done">                         state: (none = idle) | is-active | is-done | is-error
          <span class="pipe__num" aria-hidden="true">1</span>   number badge (decorative; order is the <ol>)
          <div class="pipe__frame"><canvas class="pipe__thumb" width="160" height="120" role="img"
               aria-label="Step 1 imread result"></canvas></div>  checker-free neutral backdrop = --canvas-backdrop
          <code class="pipe__name">cv.imread</code>             step name in code font
          <span class="pipe__desc">read pixels</span>           optional one-line gloss (caption size)
          <span class="pipe__time">1.2 ms</span>                tabular-nums; idle = "—", active = "running…", error = "failed"
        </li>
        ... cvtColor, GaussianBlur, Canny, imshow ...
      </ol>                                                     arrows between steps are drawn by CSS (::after), decorative
    </section>

    <figure class="edge-result">
      <div class="edge-result__stage"><canvas class="edge-result__canvas" role="img" aria-label="Canny edge result"></canvas></div>
      <figcaption class="edge-result__caption">
        <span class="edge-result__stat"><span class="edge-result__stat-label">Edge pixels</span>
          <span class="edge-result__stat-value">4.2 %</span></span>   (repeat; also thresholds, size)
      </figcaption>
    </figure>

    <aside class="callout callout--info edge-callout">          the slide-6 / slide-10 caption
      <span class="callout__icon" aria-hidden="true"></span>
      <div class="callout__title">Edges are clues, not understanding</div>
      <div class="callout__body"><p>…limitations…</p></div>
    </aside>
  </div>

  <div class="edge-lab__side stack">
    <fieldset class="fieldset edge-controls">                   threshold group
      <legend>Thresholds</legend>
      <div class="slider-field edge-control">                   existing .slider-field (label + output + range + hint)
        <label class="field__label" for="low">Low threshold</label><output for="low">50</output>
        <input class="slider" id="low" type="range" min="0" max="255" value="50">
      </div>
      ... high, blur (same pattern) ...
      <div class="edge-scale" role="group" aria-label="Detail versus noise">
        <div class="edge-scale__bar"><span class="edge-scale__marker" role="presentation"></span></div>   JS sets --pos on .edge-scale (0%..100%)
        <div class="edge-scale__ends">
          <span class="edge-scale__end edge-scale__end--start">More detail</span>
          <span class="edge-scale__end edge-scale__end--end">More noise</span>   (slide 7: "detail ↔ noise"; wording is yours)
        </div>
        <p class="edge-scale__hint">…text describing where the current setting sits…</p>   words carry the meaning, bar is a visual aid
      </div>
    </fieldset>

    <div class="cluster edge-actions"> Save experiment / Choose image / Reset buttons (.btn) </div>

    <section class="card" aria-labelledby="exp-h">
      <header class="card__header"><h2 class="card__title" id="exp-h">Saved experiments</h2>
        <span class="badge badge--info">3</span></header>
      <ul class="exp-list">
        <li class="exp-item is-selected">                       is-selected = picked for compare
          <input class="exp-item__pick" type="checkbox" aria-label="Compare experiment 12">
          <canvas class="exp-item__thumb" width="64" height="48" role="img" aria-label="…"></canvas>   (or <img>)
          <div class="exp-item__main">
            <div class="exp-item__title">Experiment 12 <span class="exp-item__time">2026-12-03 14:02</span></div>
            <div class="exp-item__meta">low 50 · high 150 · blur 5 · edges 4.2 %</div>
          </div>
          <div class="exp-item__actions"><button class="btn btn--ghost btn--sm">Open</button>
            <button class="btn btn--ghost btn--sm">Delete</button></div>
        </li>
      </ul>
      <p class="exp-empty">No saved experiments yet…</p>        shown instead of the list when empty
    </section>
  </div>
</section>

<section class="exp-compare" aria-labelledby="cmp-h">          full width below .edge-lab; 2 columns, 1 column < 760 px
  <h2 class="exp-compare__title" id="cmp-h">Compare</h2>
  <div class="exp-compare__grid">
    <figure class="exp-compare__pane">
      <figcaption class="exp-compare__label">A · Experiment 12</figcaption>
      <div class="exp-compare__stage"><canvas class="exp-compare__canvas" role="img" aria-label="…"></canvas></div>
      <dl class="exp-compare__params"><div><dt>Low</dt><dd>50</dd></div> … </dl>
    </figure>
    <figure class="exp-compare__pane"> … B … </figure>
  </div>
  <p class="exp-compare__delta">Edge fraction differs by 1.3 percentage points.</p>
</section>
```

## 2. "How this page computes" panel (slides 3, 4, 5)

```
<section class="how card" aria-labelledby="how-h">
  <header class="card__header"><h2 class="card__title" id="how-h">How this page computes</h2></header>
  <div class="how__layers">
    <div class="how__layer how__layer--js">                     modifiers: --js | --wasm | --idb (top border + chip tint)
      <span class="how__chip">JavaScript</span>                 chip = word; tint is decorative
      <h3 class="how__role">Control</h3>
      <p class="how__desc">Logic, events, UI. The DOM stays on this side.</p>
    </div>
    <div class="how__link" aria-hidden="true"><span class="how__link-arrow">↔</span><span class="how__link-text">inputs / results</span></div>
    <div class="how__layer how__layer--wasm"> … WebAssembly (OpenCV) · Compute … </div>
    <div class="how__link" aria-hidden="true"> … </div>
    <div class="how__layer how__layer--idb"> … IndexedDB · Storage … </div>
  </div>
  <dl class="how__metrics">                                     live numbers
    <div class="how__metric"><dt class="how__metric-label">Startup</dt>
      <dd class="how__metric-value"><output data-metric="startup">412</output><span class="how__metric-unit">ms</span></dd></div>
    <div class="how__metric"> Transfer … ms </div>
    <div class="how__metric"> Heap … MB </div>
  </dl>
  <p class="how__note">Measured in this browser; varies per run. Measure the pipeline, not the slogan.</p>
</section>
```
Unavailable value: put "n/a" in the `<output>` and add class `is-na` to `.how__metric` (renders muted, word "n/a" stays).
`.how__layers` is a 5-track row (layer, link, layer, link, layer) at >= 900 px; stacks vertically (links rotate to a vertical arrow) below.

## 3. Connectivity status indicators

```
<div class="status-pill is-offline" role="status">             Offline (working from cached copy)
  <span class="status-pill__icon" aria-hidden="true"></span>   (empty: CSS draws a glyph)
  <span class="status-pill__label">Offline</span>
  <span class="status-pill__detail">working from cached copy</span>
</div>

<div class="update-banner" role="status">                      Update available. Fixed bar, bottom centre; remove from DOM to dismiss
  <span class="update-banner__icon" aria-hidden="true"></span>
  <span class="update-banner__text">Update available</span>
  <button class="btn btn--primary btn--sm update-banner__action" type="button">Reload</button>
  <button class="btn btn--ghost btn--sm update-banner__later" type="button">Later</button>   optional
</div>
```
`.status-pill.is-offline` (warning tone, glyph + word) and `.status-pill.is-update` (accent tone, same markup with label
"Update available") also exist so the pill can sit in the toolbar. The `detail` stays visible on phones for these two.

## 4. Custom properties set from JS (CSSOM only)
`--pos` on `.edge-scale` (0%..100%, position of the marker). Nothing else is needed.
