# Thresholding, morphology, components, contours, distance transform, watershed
**Sources:** [D] Thresholding https://docs.opencv.org/4.x/d7/dd0/tutorial_js_thresholding.html ; Morphology https://docs.opencv.org/4.x/d4/d76/tutorial_js_morphological_ops.html ;
Contours https://docs.opencv.org/4.x/d5/daa/tutorial_js_contours_begin.html ; Contour features https://docs.opencv.org/4.x/dc/dcf/tutorial_js_contour_features.html ;
Watershed https://docs.opencv.org/4.x/d7/d1c/tutorial_js_watershed.html ; [E] Otsu 1979, Suzuki & Abe 1985, Vincent & Soille 1991.
| Call | Signature notes |
|---|---|
| `cv.threshold(src,dst,0,255,cv.THRESH_BINARY+cv.THRESH_OTSU)` | returns chosen T |
| `cv.adaptiveThreshold(src,dst,255,cv.ADAPTIVE_THRESH_GAUSSIAN_C,cv.THRESH_BINARY,block,C)` | block odd |
| `cv.morphologyEx(src,dst,cv.MORPH_OPEN,kernel)` | kernel from `cv.getStructuringElement(cv.MORPH_ELLIPSE,new cv.Size(k,k))` — delete it |
| `cv.connectedComponentsWithStats(bin,labels,stats,centroids,8,cv.CV_32S)` | returns n incl. background 0; stats row i: x,y,w,h,area |
| `cv.findContours(bin,contours,hier,cv.RETR_EXTERNAL,cv.CHAIN_APPROX_NONE)` | modifies nothing in 4.x but pass a clone to be safe |
| `cv.distanceTransform(bin,dist,cv.DIST_L2,5)` | 32F output |
| `cv.watershed(img8UC3, markers32S)` | markers in/out, −1 on boundaries |

## Measured lessons from the worked examples
* **Contour area ≠ pixel area.** For discs r = 12/18/25: pixel counts 441/1009/1961 vs. πr² 452/1018/1963, but `cv.contourArea`
  gives 408/958/1890 — the polygon through boundary pixel *centres* excludes half a pixel ring. → Area is taken from label pixel
  counts; contours are used for perimeter and hull only.
* **Circularity of digital discs ≈ 0.86–0.87**, not 1.0 (perimeter of 8-connected chain). Circularity is a relative descriptor.
* **Watershed marker fraction α matters:** two r = 30 discs 45 px apart give 1 marker at α = 0.6 and 2 markers at α = 0.75.
