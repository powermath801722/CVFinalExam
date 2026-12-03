# Deploy previews, rollback and post-deploy verification
**Sources:** [D] Deploy Previews https://docs.netlify.com/site-deploys/deploy-previews/ (redirects to https://docs.netlify.com/deploy/deploy-types/deploy-previews/) ;
[D] Manage deploys (rollback, lock) https://docs.netlify.com/site-deploys/manage-deploys/ (redirects to https://docs.netlify.com/deploy/manage-deploys/manage-deploys-overview/) ;
[D] docs/17-netlify-deployment.md ; [measured] example 03 against the example-02 local server.

## Deploy previews [D]
* With a connected Git repository, Netlify builds a **Deploy Preview** for each pull/merge request and rebuilds it on new commits;
  each preview has its own URL that can be shared for review. Previews can be disabled or password-protected in site settings.
* For us a preview is the place to run example 03 *before* merging: same `netlify.toml`, same headers (headers are global
  across contexts [D]), real CDN compression.

## Rollback [D]
* Every production deploy is kept as an immutable snapshot (deploy retention is time-limited; see Manage deploys). In the
  **Deploys** list, open an earlier deploy and choose *Publish deploy* to roll back instantly — no rebuild.
* **Lock** (stop auto publishing) keeps the rolled-back deploy live while a fix is prepared; unlock to resume auto publishing.
* Because `vendor/*` is cached `immutable` in browsers, rollback cannot "un-cache" a vendored file served under the same URL —
  another reason never to change a vendored file in place [R].

## Release procedure [R]
1. Open PR → Deploy Preview builds.
2. Run `bash knowledge/netlify-deploy/examples/03-post-deploy-check.sh <preview-url>`; expect 0 FAIL; inspect WARN lines.
3. In Chromium on the preview: DevTools Console free of CSP violations; worker reports `ready` with OpenCV 4.12.0; run a sample
   analysis; reload and confirm the archive persists (IndexedDB is per-origin: **preview origins have separate archives**).
4. Merge → production deploy → repeat steps 2–3 on the production URL.
5. If any check fails: roll back (Publish an earlier deploy), lock auto publishing, record cause in docs/known-issues.md.

## Measured behaviour of the checklist (local only; not run against the internet)
* Against the example-02 server with example 01 config: 10 PASS, 1 WARN (no `content-encoding` — the emulator does not compress), exit 0.
* Against the same server with a deliberately bad config (`"/*"` → `Cache-Control: max-age=0` only): 5 FAIL, exit code 5.
