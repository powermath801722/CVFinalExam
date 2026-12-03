#!/usr/bin/env bash
# Example 03 — post-deploy header checklist (curl only, read-only GET/HEAD requests).
# Sources: [D] https://docs.netlify.com/routing/headers/ ; [D] docs/17-netlify-deployment.md "Verification checklist".
# Usage:   bash 03-post-deploy-check.sh https://<site>.netlify.app      (or a deploy-preview URL)
#          bash 03-post-deploy-check.sh http://127.0.0.1:8080           (local server from example 02)
# Exit code = number of FAILs. WARN lines need a human look (e.g. compression is added by Netlify's CDN,
# not by the local emulator). This script only reads headers; it changes nothing on the site.
set -u
SITE="${1:?usage: $0 <site-base-url>}"; SITE="${SITE%/}"
FAILS=0
hdr() {  # hdr <path> <header-name> [extra curl args...] -> prints the header value (lower-cased name match)
  local p="$1" h="$2"; shift 2
  curl -sS -o /dev/null -D - --max-time 30 "$@" "$SITE$p" | tr -d '\r' \
    | awk -v h="$(echo "$h" | tr 'A-Z' 'a-z')" -F': ' 'tolower($1)==h {sub(/^[^:]*: /,""); print; exit}'
}
status() { curl -sS -o /dev/null -w '%{http_code}' --max-time 30 "$SITE$1"; }
check() {  # check <label> <value> <extended-regex>
  if [[ "$2" =~ $3 ]]; then echo "PASS  $1: $2"; else echo "FAIL  $1: '${2:-<absent>}' !~ /$3/"; FAILS=$((FAILS+1)); fi
}
warn() { if [[ "$2" =~ $3 ]]; then echo "PASS  $1: $2"; else echo "WARN  $1: '${2:-<absent>}' (expected /$3/)"; fi; }

echo "== Post-deploy checklist for $SITE =="
check "GET / status"                         "$(status /)"                                    '^200$'
check "GET /index.html cache-control"        "$(hdr /index.html cache-control)"               'must-revalidate'
check "document CSP script-src 'self' (D2)"  "$(hdr / content-security-policy)"               "script-src 'self';"
if [[ "$(hdr / content-security-policy)" == *"'unsafe-eval'"* ]]; then
  echo "FAIL  document CSP must NOT contain 'unsafe-eval'"; FAILS=$((FAILS+1)); else echo "PASS  document CSP has no 'unsafe-eval'"; fi
check "worker CSP (needed by Embind glue)"   "$(hdr /workers/vision.worker.js content-security-policy)" "'unsafe-eval'"
check "nosniff"                              "$(hdr / x-content-type-options)"                '^nosniff$'
check "opencv.js status"                     "$(status /vendor/opencv-4.12.0/opencv.js)"             '^200$'
check "opencv.js cache-control immutable"    "$(hdr /vendor/opencv-4.12.0/opencv.js cache-control)"  'max-age=31536000.*immutable'
check "opencv.js content-type"               "$(hdr /vendor/opencv-4.12.0/opencv.js content-type)"   'javascript'
warn  "opencv.js compressed (br/gzip)"       "$(hdr /vendor/opencv-4.12.0/opencv.js content-encoding -H 'Accept-Encoding: br, gzip')" '^(br|gzip)$'
check "unknown path is 404"                  "$(status /this-path-should-not-exist-$$)"       '^404$'
echo "== $FAILS FAIL(s). Then, in a real browser: Console has no CSP errors; worker reports ready 4.12.0. =="
exit "$FAILS"
