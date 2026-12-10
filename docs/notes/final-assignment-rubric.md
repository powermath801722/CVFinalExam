# CAI 2840 Final Project — official assignment (owner-supplied, 2026-12-10)

Parts: (1) Application live on Netlify + public GitHub (150 pts, live before class Sat Dec 5 2026); (3) 7-minute pitch with live demo + slides PDF (75 pts, Dec 5, in class — date has passed); (2) two-page paper PDF (75 pts, due Fri Dec 11 2026 11:59 PM).

Application requirements (rubric points): real problem for a clearly named user (20); ≥3 course techniques from ≥2 groups, each doing real work (50); runs on the user's own photo — upload, take a photo, or webcam (20); in-app "How it works" page listing techniques, score on a ≥20-image test set with known answers (accuracy, count error or confusion table), and two images where it fails and why (25); runs in browser on Netlify, opens first try on laptop and phone, no sign-in, processed on device (20); public GitHub repo, README: what it does, who it is for, which techniques, which file each technique lives in (15).

Technique menu groups: A image fundamentals (thresholding/masks Labs 01–02; histograms & colour segmentation Lab 03; filtering blur/sharpen/edges Lab 08; restoration Lab 10); B shapes/geometry/motion (contours, counting & shape measurement Lab 05; Hough Lab 09; alignment Lab 11; …); C deep learning (…).
Our mapping: A thresholding + masks (Otsu/Triangle/adaptive/global, binary masks, morphology clean-up); A filtering & edge detection (Gaussian blur, top-hat background, Canny Edge Lab); B contours, counting & shape measurement (connected components, distance-transform watershed separation, contour perimeter/circularity/solidity/axes).

Paper: exactly two pages (+ optional references page), single-spaced, 11–12 pt, 1-inch margins, PDF. Top of page one: name(s), app title, Netlify URL, GitHub URL. Six headings in order: The problem; What the app does; The computer vision behind it; How well it works; Limits and responsible use; How I built it (tools incl. Claude Code — what you asked it to do, and one thing you had to fix or change yourself). Cite every dataset, model and source.
AI tools expected; must be able to explain, defend and change every part; paper must say how AI tools were used.
