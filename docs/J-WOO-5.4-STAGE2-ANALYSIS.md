# 5.4 Stage 2 — actual waveform analysis candidate

Base: stage 1 technical closure 29500142f1e5a6ce5c62b64811fb03bd5834d7b2. WORLD pinned c794856b537758a3d300757db2e5e31685a822c2; C++ DIO + StoneMask, 10 ms time grid, 10 second blocks with 300 ms neighboring context. Input is the current generated monophonic WAV; normalized finite PCM, 16–96 kHz divisible by 100, <=610 seconds and 120 MiB upload. No Python requirement for runtime. No audio mutation, synthesis request or external upload in analysis. Local endpoint authenticated under existing loopback origin/session rules. Analysis source hash + algorithm revision key, 24 MiB bounded LRU, cleared on server session revoke or restart. Browser checks source SHA-256 and discards stale responses. Temporary raw file removed after processing. Stage 2 candidate payload includes native executable and WORLD notice when built with JWOO_ANALYZER and JWOO_WORLD_LICENSE. No production deploy.

Actual measured F0 is visually separate from the existing synthesis input pitch editor. Graph shows pitch contour, waveform min/max, reference score note and voiced-region blob. Note bounds are observed first/last voiced bins inside score note interval, not exact phoneme segmentation or a general melody transcription. Uncertain/unvoiced windows retain no fabricated F0; drift is least-squares trend, modulation RMS is residual, not an independent vibrato frequency detector. Tempo map uses piecewise time conversion. Current scope is single rendered vocal; ensemble track analysis and integration will follow in stage 6. Native tuning mutations and export still belong to later stages. Human audition/physical device latency remain mandatory stage 7 gates.

Acceptance: pure tempo/inverse/invalid data tests, real native Windows/Mac ARM/Mac Intel actual TIGER v106 and Chiaki v1.7 analyses with multi-note variable-tempo score, source hash, independent WAV envelope comparison, per-note pitch deviation <=65 cents for actual neutral renders, observed voiced coverage >40%, explicit silence and synthetic reference check, content-key cache miss/hit and changed-content miss, auth/origin/type rejection, chunk seam test, actual browser native bridge relay on Windows with male/female WAV, visible graph pixel and mapped note checks, cache and invalidation, legacy regression. Record results before completion. Current state COMPLETE_TECHNICAL — stage 2 acceptance passed; 2/7 stages (28.6%).


## Verified closure — 2026-12-06

- Tested commit: 149c64eb220f21790b88645af92c287f5602d9ce
- Workflow: https://github.com/HarryPottea/luvia-score-studio/actions/runs/47628459147 — 7/7 jobs successful.
- First run 47617006969 exposed missing explicit C++ <string> include under Windows MSVC. Fixed at tested commit; all jobs rerun successfully, no thresholds changed.
- Regression: 495/495 tests on each Linux, macOS and Windows (1,485 total executions); browser regression includes PASS_JWOO53_FINAL_BROWSER_INTEGRATION.
- Real native analysis: six model/platform combinations, 24 mapped notes in seven-second variable-tempo Korean vocal fixtures. Observed absolute center pitch deviation at most 2.449 cents, minimum voiced coverage 81.33%. These are deviation from score, not analyzer ground-truth error. Every result had 700 10ms frames, checked waveform envelope against PCM, unchanged original SHA-256, first miss then hit, zero AI resynthesis during analysis.
- Maximum first-request time per platform (including local bridge): Mac ARM 162.952 ms; Mac Intel 303.102 ms; Windows x64 382.146 ms. Not physical device or continuous song latency.
- Each native platform passed PASS_JWOO54_ANALYSIS_BOUNDARIES (31-second synthetic tone, chunk seams, auth, malformed requests, silence, cache content key). Windows headless browser passed PASS_JWOO54_REAL_BROWSER using actual native synthesis and WORLD analysis via test-only transport relay, male/female, visible canvas, mapping, cache, and invalidation.
- Logs: Windows job 146015223057; Mac ARM 146015223094; Mac Intel 146015223026.
- Scope complete: read-only actual vocal analysis and visualization, score mapping, bounded local cache. Blob bounds are score-window observations, not exact phoneme segmentation; residual modulation RMS is not a vibrato frequency detector. Full production installer, physical device latency, actual listening, direct audio editing, ensemble and export integration remain later-stage gates. No production deployment.
- Next: stage 3 mouse-based non-destructive audio tuning; separate approval required.

Documentation-only closure; tested source and test criteria unchanged.
