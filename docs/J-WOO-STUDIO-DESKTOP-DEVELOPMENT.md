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
