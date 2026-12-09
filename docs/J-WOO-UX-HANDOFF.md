# J-WOO UX rebuild — current handoff
2026-12-09 KST
Branch: feature/jwoo-desktop-ux-rebuild-20261208
Baseline: 0697e7718cff0c144496b71c77ce75efdb905b47
Stage 1/2 ACCEPTED, 2/5=40%. Stage 3 IN_PROGRESS; physical acceptance and release pending.
3A 63334191c0bd40b0deb7b936b0a2d77df9626878 run 48191184090 3/3 PASS, 32/32 units.
3B 08e75531fe3ec7fac728a44684893631615b9ad6 run 48202698015 3/3 PASS; persistent canvas, same DOM, target switch, viewport preservation, actual pointer zoom/seek, synthetic Electron both OS. Actual native singing NOT_RUN.
3C candidate: optional strictly validated desktopView metadata (JSON and .jwoo container), restore viewport/cursor/selection/inspector; previous original separately labeled and exportable, protected edited archive max two retained without automatic eviction, capacity guard on new render and restore, explicit release confirmation, separate stale WAV save/listen, current output guards retained. Audio archive is memory-only, not persisted across app restart; pending/unprocessed edits not treated as committed output. Tests added for archive logic, metadata rejection, real browser save/restore and exact stale original WAV. Native edited archive and actual .jwoo UI restore still require verification. Candidate CI not yet verified. Legacy project files remain accepted; older versions may not accept new optional metadata.
Next: inspect exact-head CI and fix any failures. Complete native edited archive verification, missing full V1.1 visual/interaction parity (plan pitch/lyric, measured layer, etc.), then actual native output/edit/session tests before stage 3 acceptance. No merge/deploy. No partial stage credit.
