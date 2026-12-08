# J-WOO Studio Desktop — integrated development gate

Baseline: J-WOO 5.4 candidate c117805d51ab439e46d6be8ed297d84e28192031, PR #63, hosted run 47744265912. Preserve the baseline, original model terms, source score, profile, output integrity, and all acceptance checks. This branch is unreleased and is not a completed stage.

## Reference requirements
- Celemony Melodyne Main Tool: https://helpcenter.celemony.com/M5/doc/melodyneStudio5/en/M5tour_ToolMain?env=standAlone — context-sensitive pitch, timing and length; monitored editing.
- Melodyne transport: https://helpcenter.celemony.com/M5/doc/melodyneStudio5/en/M5tour_PlaybackScrollZoom_studio_2 — ruler-based playback and keyboard transport.
- Apple Flex Pitch: https://support.apple.com/guide/logicpro/edit-pitch-and-timing-with-flex-pitch-lgcpc53e6bef/12.3/mac/15.6 — contextual note manipulation.
- Electron security: https://www.electronjs.org/docs/latest/tutorial/security/ — isolated sandboxed renderer, no arbitrary navigation or privileged renderer APIs. Electron is a candidate, not an installed dependency.

## Gates
1. Reference review and desktop architecture — in progress; final framework choice and full reference comparison open.
2. Standalone application shell and engine lifecycle — not verified; do not disable existing local authorization or expose engine port externally.
3. One screen UI — require no page-level vertical scrolling at 1366x768; only timeline pan/zoom and bounded optional panels. Unify score-plan editing with measured audio without misrepresenting source versus output coordinates.
4. Shared transport — candidate cursor, loop and keyboard changes; actual browser and device checks required.
5. Direct editing — pitch, time, length, split/merge, phoneme timing, expression, automatic analysis, undo/redo, latest-output guard; immediate preview must distinguish approximation from committed output.
6. Korean singing — compare same score and lyrics with licensed voices; human native Korean listening required. No automatic PASS inferred from rendering, and no unapproved model modifications or commercial use.
7. Local projects, native save, offline core, restart, preserved files and Logic ZIP/MIDI — complete integration and verification required.
8. Final full exact-commit CI and physical device acceptance; only then private distribution. No production web deployment or paid subscription.

Use branch-scoped lightweight tests during development. Do not launch the existing full 5.4 release workflow on this branch until the integrated implementation and light checks are ready. No gate is waived and full validation of the eventual final commit is mandatory. Existing candidate stays unchanged.

## Integrated candidate handoff (2026-12-08)
Electron selected for the standalone shell: existing browser UI reused in sandboxed, context-isolated renderer; loopback engine lifecycle owned by main process, per-launch credential not exposed to renderer, persistent separate project partition, remote navigation denied. Melodyne-inspired contextual pitch/time/length and shared transport, Flex Pitch-style note manipulation; no claim of commercial-product feature parity. One canvas and bounded settings panel checked at 1366x768. Existing score input and original audio retained; committed native outputs separately hashed. Native project recovery and score-origin WAV/MIDI export verified in hosted Electron.

Candidate evidence: commit `219157c5c582ac8c6caa4f297ee2ae2598739fa8`; runs 47975741049, 47975741095, 47975741105 all successful. Real Windows/macOS native pitch, timing, split/merge, undo/redo, pronunciation A/B, edited-session restore and export verified. This establishes readiness to start the stage 8 automated regression, not final acceptance. Human native Korean listening, actual Logic import, physical-device/offline user acceptance remain mandatory and unverified; no model redistribution, release or production deployment. Stage 8 workflow retains legacy 5.4 tests and adds desktop tests on one exact commit. Legacy installer outputs are checked locally in CI instead of uploaded; no distribution from this workflow.
