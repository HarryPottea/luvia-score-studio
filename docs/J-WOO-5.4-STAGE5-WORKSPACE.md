# J-WOO 5.4 — Stage 5 actual-audio workspace
Base: stage 4 verified closure 3939b007406f40c5d3ff1ebbc0ee250156c547d0.

## Reference review (2026-12-07)
- Celemony Melodyne 5 Main Tool https://helpcenter.celemony.com/M5/doc/melodyneStudio5/en/M5tour_ToolMain?env=standAlone — context-dependent note-body pitch/time and note edges; adopt axis lock and handles, not proprietary source, assets or UI.
- Melodyne playback/navigation https://helpcenter.celemony.com/M5/doc/melodyneStudio5/en/M5tour_PlaybackScrollZoom_studio_2 — time ruler navigation, zoom and playback.
- Melodyne Note Inspector https://helpcenter.celemony.com/M5/doc/melodyneStudio5/en/M5tour_NoteInspector?env=standAlone — selected-note numerical editing; keep J-WOO source note details and existing modulation/drift/formant/gain controls.
- Melodyne display options https://helpcenter.celemony.com/M5/doc/melodyneStudio5/en/M5tour_ViewOptions-stand-alone — independent display layers and optional follow.
- Dreamtonics Synthesizer V Studio 2 Pro interface https://sv2.docs.dreamtonics.com/en/interface and piano roll https://sv2.docs.dreamtonics.com/en/pianoroll — linked waveform/pitch and parameter panels; distinguish AI synthesis parameters from actual rendered audio.
No claim of Melodyne-equivalent acoustic processing or copied design.

## Implementation
One responsive ivory/green workspace with a shared source-duration ruler and zoom/pan, pitch/PCM graph, destination timing strip, right-side selected-note inspector (stacked when narrow), focus mode, layer toggles and common transport. Original green, intended source-coordinate pitch brown, actual latest output blue; actual time-edited WAV is reanalyzed with hash/format validation before final state/export. Destination outlines use measured pitch within destination windows, not newly detected phonemes. Original score windows remain the reference for pitch and smart-tool hit tests; the destination strip remains directly editable after timing movement. Shared note selection; smart tool (1) uses body movement axis lock and edges for time length; explicit pitch (2) and pen (3) retain previous editing paths. Space and contextual Ctrl/Cmd-Z/Shift-Z, Alt precision. Histories are separate pitch and timing histories; changes to pitch invalidate time-edited output until explicit reapply. Selected-range looping and source/latest output transport; clock from scheduled Web Audio playback or native audio element, common seek marker, optional follow. Playback region bounded to 30 seconds; no stale playback of invalid timing edits. Original WAV and score remain immutable. Stage 6 will persist projects and consolidate exports; stage 7 includes physical-device UX and acoustic acceptance.

## Acceptance
- Four pure tests for contextual gesture, coordinate mapping, clock and viewport.
- Full regression and previous native/actual-browser suites on all applicable runners; Windows actual-native browser test additionally verifies both voice types, smart pitch drag, horizontal move, edge resize, exact final analysis SHA, shared zoom/pan, note inspector, focus, layers, playback clock advancement and aligned playheads, seek, responsive stacking, stale guard. Prior timing and tuning functionality must continue to pass.
- Hosted browser validation does not establish physical acoustic latency or listening quality. No production deployment.
- Current SOURCE_PREPARED / NOT_RUN.
