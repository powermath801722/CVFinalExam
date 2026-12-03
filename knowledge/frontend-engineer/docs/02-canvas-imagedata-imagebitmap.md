# Canvas 2D, ImageData and createImageBitmap for scientific images
**Sources:** [D] MDN Pixel manipulation with canvas https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Pixel_manipulation_with_canvas ;
[D] MDN `ImageData` https://developer.mozilla.org/en-US/docs/Web/API/ImageData ; [D] MDN `getImageData`
https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/getImageData ; [D] MDN `putImageData`
https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/putImageData ; [D] MDN `getContext` (willReadFrequently)
https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/getContext ; [D] MDN `imageSmoothingEnabled`
https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/imageSmoothingEnabled ; [D] MDN `createImageBitmap`
https://developer.mozilla.org/en-US/docs/Web/API/Window/createImageBitmap ; [D] MDN `OffscreenCanvas` https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas .

## ImageData ([D])
* `ImageData` = `width`, `height`, `data: Uint8ClampedArray` of length `width*height*4`, row-major, **RGBA, non-premultiplied**,
  pixel (x, y) at offset `4*(y*width + x)`. `new ImageData(data, width)` wraps an existing buffer (no copy).
* `Uint8ClampedArray` clamps on write (300 → 255, −5 → 0) and rounds — use it only for display buffers, never for intermediate maths.
* `getImageData` returns a copy; canvases store premultiplied alpha internally, so `putImageData` → `getImageData` may not
  round-trip exactly for semi-transparent pixels (MDN warns of this lossy conversion). **Analysis must read original pixels from
  the decoded source, not from a canvas that has been drawn with alpha.**
* `getContext('2d', { willReadFrequently: true })` hints the browser to keep the canvas on the CPU — use it for canvases you
  read back repeatedly (e.g. extracting pixels to send to the worker).
* Cross-origin images taint the canvas (`getImageData` throws `SecurityError`). Not an issue for local files (`File` → Blob URL / bitmap).

## Displaying microscopy pixels honestly ([R], built on [D] facts)
* Zoomed views: `ctx.imageSmoothingEnabled = false` so each image pixel becomes a crisp block — interpolation invents values
  between pixels and hides single-pixel detail.
* Overlays live on a separate canvas stacked above the image (or composited each frame) — never burned into the stored image.
* High-DPI: set `canvas.width = cssWidth * devicePixelRatio` and scale the context, otherwise text/lines blur; pixel blocks of the
  image itself are positioned with integer device pixels where possible.

## createImageBitmap ([D])
* `createImageBitmap(source, [sx, sy, sw, sh], options)` → `Promise<ImageBitmap>`; source may be a `Blob`/`File`, `<img>`,
  canvas, `ImageData`, video, etc. Decoding happens off the main thread in modern browsers, and it is available in workers.
* Options: `imageOrientation` (`'from-image'` | `'flipY'` | `'none'`), `premultiplyAlpha` (`'default'` | `'premultiply'` | `'none'`),
  `colorSpaceConversion` (`'default'` | `'none'`), `resizeWidth`, `resizeHeight`, `resizeQuality`.
* For analysis use `premultiplyAlpha: 'none'` and `colorSpaceConversion: 'none'` so the browser does not alter the stored
  values ([R]); record the choice in provenance. Decide `imageOrientation` explicitly (EXIF rotation changes geometry).
* `ImageBitmap` is **transferable** → `worker.postMessage(bmp, [bmp])`; in the worker draw it to an `OffscreenCanvas` and read
  `getImageData`. Call `bitmap.close()` when done to release memory promptly.
* Browser decoders deliver 8-bit RGBA: 16-bit TIFF/PNG precision is lost (one reason the app is "8-bit analysis only").

## Label buffers → overlays
* Segmentation labels are `Int32Array` (0 = background). Render to RGBA by colour-hashing the label and drawing boundary pixels
  only (outline view) or a translucent fill — see `examples/02-label-overlay.mjs`. Boundary detection is a 4-neighbour test, O(n).
