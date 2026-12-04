# Step 12 assignment (verbatim from the owner's request)

STEP 12 — Troubleshooting and recovery
Revised assignment
Build a complete troubleshooting and recovery system for MicroScope Research Lab.
Document and test the following failure categories:
1. OpenCV.js fails to load.
2. WebAssembly initialization fails.
3. Worker crashes or becomes unresponsive.
4. Image decoding fails.
5. Images exceed available memory.
6. Processing takes too long.
7. cv.Mat objects are not released.
8. Segmentation produces empty or incorrect masks.
9. Database upgrades become blocked.
10. IndexedDB transactions abort.
11. Storage quota is exceeded.
12. Research projects become corrupted or incomplete.
13. Export or import fails.
14. Cached application assets become outdated.
15. Netlify deployment fails.
16. Incorrect image calibration produces misleading physical measurements.
17. Statistical results become invalid because of inappropriate replication.
18. Unsupported image formats produce unexpected behavior.
For each problem, document:
* Observable symptoms.
* Likely causes.
* How to reproduce it safely.
* How to inspect it in Chrome DevTools.
* Which agent is responsible.
* Immediate recovery steps.
* Permanent prevention measures.
* How to verify the fix.
Include detailed instructions for:
* Chrome DevTools Console.
* Application panel.
* IndexedDB inspection.
* Storage inspection.
* Network inspection.
* Worker debugging.
* Memory profiling.
* Clearing site data.
* Reloading and restoring the application.
Implement an in-app recovery interface.
Provide:
* Reset processing worker.
* Cancel current operation.
* Clear temporary processing resources.
* Export research data before destructive resets.
* Reset IndexedDB with explicit confirmation.
* Recover from interrupted analysis where possible.
Never automatically delete original research images or user annotations without explicit consent.
Save the results in docs/troubleshooting.md and link to it from the application.
 
⸻
 
STEP 13 — Final examination and submission
