# J-WOO Studio Desktop — UX rebuild contract
Status: DESIGN_V1_APPROVED / STAGE_2_MOBILE_REVIEW_ACCEPTED / STAGE_3_IN_PROGRESS
Date: 2026-12-08 KST
Baseline application commit: 0697e7718cff0c144496b71c77ce75efdb905b47 (stage 8 automated run 47976513724, 14/14 PASS).
Packaging-only previous PR #64 head: 011b6ba03640c46d1e15a8ad295fd8646ddccd7c. Do not modify or merge that PR. Keep existing release and production unchanged.
Physical Windows feedback: fixed-small note blocks, inability to zoom sufficiently, unable to drag playhead, uncomfortable real-vocal layout, unwanted separation of input and actual audio. UX acceptance FAILED. No physical acceptance or release authorization.

## Sources and design intent
- Melodyne Main Tool: https://helpcenter.celemony.com/M5/doc/melodyneStudio5/en/M5tour_ToolMain?env=standAlone
- Melodyne transport/navigation/zoom: https://helpcenter.celemony.com/M5/doc/melodyneStudio5/en/M5tour_PlaybackScrollZoom_studio_2
- Synthesizer V Studio 2 Pro piano roll / interface / pronunciation: https://sv2.docs.dreamtonics.com/en/pianoroll ; https://sv2.docs.dreamtonics.com/en/interface ; https://sv2.docs.dreamtonics.com/en/phonemes
- Logic Flex Pitch: https://support.apple.com/guide/logicpro/edit-pitch-and-timing-with-flex-pitch-lgcpc53e6bef/12.3/mac/15.6
Use contextual note manipulation, independently zoomable timeline/pitch viewport, direct transport, shared note/curve display. Original J-WOO visual identity; do not copy proprietary artwork or claim feature parity.

## Non-negotiable acceptance (V1 approved 2026-12-08)
UX01 ONE WORKSPACE: one persistent editable timeline before/after synthesis. Same viewport, playhead and selection across generation, undo, save/restore. No mandatory input/actual tab switch. Distinguish planned notes, measured output and stale results. Original score remains protected.
UX02 BLOB GEOMETRY: duration controls width, zoom controls time scale and pitch lane scale; dragging visibly previews movement. Contextual body/edge handles and selected-state feedback. No fixed 16px block height limitation; short notes remain selectable with zoom.
UX03 NAVIGATION: continuous independently adjustable horizontal/vertical zoom and pan; anchor around pointer or selection; fit all/selection; visible axes and scrollbar; mouse, trackpad, keyboard. Proposed 4x time-scale change and 2x pitch-lane scale verified numerically in a controlled fixture, then owner approves practical range.
UX04 TRANSPORT: actual mouse pointer click and drag on ruler/playhead from multiple times, including during playback; shared cursor and audible restart at intended position, pause/stop, loop independently, Space/Home, zoom does not reset position. No synthetic value assignment as sole evidence.
UX05 EDIT: note body vertical pitch/horizontal timing, edges length, split/merge, multi-select, pitch curve tools, undo/redo. Actual output commit vs preview distinguished. No pretend waveform or unsupported engine capability. Re-synthesis changes invalidate old measured results until regenerated; destructive edits explicitly blocked when stale; no silent discard of audio edits.
UX06 WORKFLOW: edit lyrics/phonemes, render, auto-analyze, direct audio tune, audition, save, reopen, export on same canvas. Optional collapsible inspector; screen space dedicated to editor; fixed overall viewport at 1366x768 and 1920x1080, internal timeline pan/zoom allowed.
UX07 PRESERVATION: score creation/notation/print, authentication and sandbox, model licensing, original and edited WAV hashes, projects and Logic export, no baseline data migration/destruction; retain existing regression assertions or add stricter equivalent assertions with rationale. No test weakened to obtain green.
UX08 REAL ACCEPTANCE: automated pointer actions using mouse.move/down/up/wheel, geometry assertions, screenshots before/after, real audio playback/engine checks plus actual Windows then Mac user acceptance. User listening and actual Logic import separate mandatory gates. No production deployment/merge/distribution; private test artifacts only under existing authorization.

## Stages
1 Design/reference: reference interaction matrix, layout options, approved visual and workflow; owner approval required.
2 Executable prototype: isolated fixture-only prototype, actual pointer/zoom/seek/edit/selection tests and screenshots; owner reviews working prototype; no engine integration claim.
3 Integration: retain existing engine and score workflow, implement unified viewport/state and actual audio editing/transport, save/restore/export; targeted automated tests + actual native output evidence.
4 Full regression and private candidate: exact-commit full previous 14-job coverage plus stronger UX gates and screenshots, no old tests weakened, private Windows/macOS candidate.
5 Physical acceptance: Windows first, then Mac; user evaluates work scenario, Korean singing listening, offline and actual Logic import. Resolve all blocking defects and revalidate changed commit. Final completion only when all gates met. Release separately authorized.
Stage 1-5 progress = number of fully accepted stages / 5, not overall old software implementation; no partial stage credit. Current 2/5 (40%). An automated PASS does not equal owner acceptance.

## Cross-chat protocol
At beginning of every development chat read this contract and docs/J-WOO-UX-HANDOFF.md from actual branch head; check current commit/diff and workflow status/logs for that exact SHA. Never rely on old percentages or stale chat summaries alone. At each meaningful checkpoint update handoff, with commit or test evidence SHA, approved decisions, pending gates, known defects, next exact task and user action. Avoid moving goalposts. Keep immutable baseline and prior evidence. Before switching chats, commit checkpoint and give short resume message. If work is awaiting GitHub status, do not pretend to run asynchronously; report run URL and next action. If a design or acceptance decision is needed, ask once at stage boundary. Low-risk authorized implementation work proceeds within approved stage, not repeated requests for permission. Stage 1 design approved by owner on 2026-12-08; stage 2 fixture-only prototype authorized. Stage 2 mobile demonstration explicitly approved 2026-12-09; stage 3 integration authorized. Physical device hands-on acceptance remains required at stage 5.
