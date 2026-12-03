# J-WOO 5.1 Stage 2 — Voice Library
Scope: real browser UI connected to Stage 1 authenticated local API; no production deployment. Actual native installer and service integration are Stage 3/4.
- Managed capability detection from /health; existing legacy engine remains compatible. Local authorization uses existing pairing UI, no mandatory manual key.
- In-dialog editorial ivory catalog: gender filters, installed and available states, unavailable male candidate; official terms link and explicit consent before POST /install. No arbitrary URL or browser model download.
- Poll authoritative job state; bytes/percentage and actual install/probe/commit states; cancellation/retry, failed and unknown state. No silent retry of an ambiguous POST. Closing leaves native job active and stops polling; reopening/reload refresh from engine. Disconnect clears local catalog state.
- Refresh /voices after installed; select real discovered model, never manufacture a singer. Block single/ensemble render during install/uncertain state, preserve existing score and selection where possible. Authentication stays on the existing loopback boundary.
- Browser CI synthetic API test covering pairing, consent, filter, unavailable male, progress, cancel, failure/retry, close/reopen, reload, lost response, disconnect, legacy compatibility; Stage 1 actual native API evidence remains separate. Final real user device and actual native consent deferred to Stage 5. Male authorized distribution and release signing unchanged.
- Completion pending exact source automated regression and new browser acceptance; no new release.

- Follow-up: preserve current selections and edits on managed dialog reopen, use exact catalogId plus gender from registered model rather than display-name matching, block project operations while installing, guard stale selection requests. Existing legacy models remain supported; catalogId is optional. New code requires exact source CI.

## Closure — 2026-12-03
Tested commit 77ac2d44bb460e405a01a3b5661e3e1f43bfc10e: all eight workflows PASS. Voice Library browser job 144029411610 PASS_STAGE2_VOICE_LIBRARY_UI, all consent/filter/progress/cancel/retry/reopen/reload/model refresh/lost-response/disconnect/legacy gates true (synthetic API). macOS ARM initially official HTTP 429; only failed job rerun, run 47041118177 attempt 2 success (ARM 144034124011), actual managed install and real male/female WAV. STAGE2_COMPLETE / STAGE3_GO. No release authorization.
