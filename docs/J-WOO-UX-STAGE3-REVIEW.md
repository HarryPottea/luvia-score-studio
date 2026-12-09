# Stage 3 integration review — 2026-12-09 KST
Status CANDIDATE / exact-head tests pending. Stage 1/2 accepted, 40%.
Baseline 0697e7718cff0c144496b71c77ce75efdb905b47. Prior 3I e989c6bdf55db83f0ce7817106df4d56e5c4ae78: light 3/3 (43/43 units), native 2/2. 
| Contract | Runtime implementation and evidence |
|---|---|
| UX01 | Persistent shared canvas, input/actual targets, view and selection metadata, exact session restoration. 3H synthetic group selection restoration passed. |
| UX02 | Responsive block geometry, adaptive smart threshold, selected edge grips, grouped pointer preview. Previous compact synthetic and native single pitch tests passed. |
| UX03 | Anchored independent zoom, fit all/selection, overview pointer+keyboard, follow, visible pan range; 4x/2x synthetic tests passed. |
| UX04 | Captured ruler and blank-lane line drag, shared cursor, actual playback, keyboard, loop and audition. Existing tests retained. |
| UX05 | Score-derived input lyric/pitch/geometry, actual native pitch/time, split/merge, history, group pitch/time (synthetic proven), strict collision/merged-range protection. 3J adds actual native group proof. |
| UX06 | Unified workspace, optional inspector, FHD/1366/compact geometry, session/export. 3J wave collapse. |
| UX07 | Protected score, exact WAV, strict session validation, archive checkpoint integrity. 3J actual process restart proof required. |
| UX08 | Real mouse automated and native outputs; full CI and physical acceptance are stages 4/5. |
## Design differences / limits
Implementation preserves the approved ivory/forest/sage identity and interaction intent, not exact pixel reproduction. Runtime axis/ruler dimensions differ (48px/22px vs concept 74px/38px), toolbar positions adapt to compact screens; waveform collapse is explicit, not freely resizable. Score-derived input note identity is fixed to source score: free creation of new notes directly in vocal timeline is not implemented, use source score editor. Split/merge on actual timing is supported under existing constraints, not arbitrary score edits. Actual group resize is supported for intact nonoverlapping notes only; partial merged selection rejected. Local archive saving is explicit, opaque historical edit history not replayable; no automatic recovery of unsaved state. Browser/hosted visual geometry is not user visual acceptance. Actual acoustic intelligibility, Logic import, device and trackpad behavior remain unverified. No weakening of contract; any user-facing divergence affecting acceptance requires correction or owner decision. Do not declare stage 3 accepted until exact candidate tests and unresolved contract differences reviewed.

## 3K candidate update
Direct vocal-only note creation implemented; drag in input tool, default 아, existing note edits remapped atomically, undo/redo and portable metadata. Source score remains immutable. Restricted to existing selected score duration, originally empty source intervals and non-overlapping effective plan; no arbitrary polyphony or extension beyond score. Actual native and synthetic UI checks pending. Prior 3J 5/5 PASS (44/44 units), including native group edits and native archive process restart. This supersedes the earlier direct-creation gap only after tests pass.
