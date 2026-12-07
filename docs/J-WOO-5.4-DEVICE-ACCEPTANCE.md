# J-WOO 5.4 — Stage 7 release candidate / acceptance gates

Base: stage 6 verified commit 3a007690f93b6699a03af9c818fd4b5b0e48c2ea, Actions run 47742228258. Stage 7 is not complete until the gates below are all satisfied. No production deployment in this candidate workflow.

## Hosted gates
All prior regression, browser and native tests retained. Build macOS arm64/x64 and Windows x64 packages with pinned WORLD and Signalsmith analyzer, bundled review site, existing profile identity, licensed dependency notices and original model consent policy. Verify actual installed native WAV analysis, source hash, auth and packaged capabilities, restart, signed-test-key fallback, profile preservation and candidate digests. Candidate artifacts only; macOS ad hoc signing is not notarization, Windows installer is not an authenticated publisher signature. No model weights or real user data in artifacts.

## Physical acceptance (initially NOT_RUN)
Record exact candidate commit, artifact digest, OS/device/browser, measured result and anonymized evidence per test. Hosted CI is not physical acceptance.

| ID | Required evidence | Initial |
|---|---|---|
| D01 | Mac mini, MacBook and Windows x64: correct package, install with normal per-app OS consent, launch, existing profile/model preservation | NOT_RUN |
| D02 | Browser pairing, restart, revocation, wrong-origin/auth rejection; actual save dialog and downloaded file | NOT_RUN |
| D03 | Both licensed voices: real Korean phrase, pitch and timing edits, A/B, undo/redo, original and latest WAV hash, human listening for naturalness, artifacts, intelligibility | NOT_RUN |
| D04 | Actual device UI use: mouse edit, zoom, seek, playhead, loop, stale output guard, responsive inspector; note task times and usability defects | NOT_RUN |
| D05 | Save .jwoo and close/reopen, exact original/edited audio and histories, backing and ensemble restore without re-render; corrupted input rejected | NOT_RUN |
| D06 | Actual Logic Pro on supported Mac: import dry aligned stems at score start and optional tempo MIDI, inspect meter/tempo, sample alignment, audible playback and no doubled offset | NOT_RUN |
| D07 | Score editing/layout/print, restart, recovery, file preservation and final user acceptance | NOT_RUN |
| D08 | After all gates pass: publish exact accepted candidate, confirm deployed version and authorized origin, smoke test, rollback evidence | NOT_RUN |

Mac mini may be operated by the authorized local agent only if reachable; MacBook/Windows and human listening require real access and an actual listener. No global security bypass, no deployment before all required evidence; do not upload voice weights or generated vocals. A failed item must be repaired and retested on the new exact candidate. Keep older 5.1 profile identifiers for compatibility; the legacy 52/53 signed-fallback fixture tests are synthetic versions, not release version numbers.
