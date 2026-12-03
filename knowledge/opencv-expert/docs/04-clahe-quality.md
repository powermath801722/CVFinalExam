# CLAHE, filtering and quality metrics
**Sources:** [D] Histograms https://docs.opencv.org/4.x/d7/d32/tutorial_js_histogram_equalization.html ; [E] Zuiderveld 1994; Pech-Pacheco 2000; Pertuz 2013.
* CLAHE: `const c = new cv.CLAHE(2.0, new cv.Size(8,8)); c.apply(gray, out); c.delete();`
* Variance of Laplacian: `cv.Laplacian(g, lap, cv.CV_64F); cv.meanStdDev(lap, m, s); focus = s.data64F[0]**2`.
* `bilateralFilter` rejects 4-channel input — convert to gray or RGB first.
