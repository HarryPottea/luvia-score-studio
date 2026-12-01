# J-WOO 5.0 — vocal-first implementation plan (2026-12-01)

Target: composer-authored score -> Korean male/female singing -> synchronized WAV -> Logic Pro. Guide tracks first, not a Synthesizer V replacement. Preserve production main and existing notation functions. This branch is stacked on PR #34; reconcile with current main before merge. No deployment or automatic installation.

## Milestone 1: actual singing baseline (IN PROGRESS)
- Existing native OpenUtau Core runner, read-only MusicXML adapter, local pairing, and platform installers are reused.
- This change: strict WAV structure/sample validation and trailing-silence padding; synthetic tests. No claim of real singing. The duration check is coarse and does not verify pitch, phonemes, or onset alignment. WAVE_FORMAT_EXTENSIBLE and compressed formats are rejected until independently supported.
- Next: verify preview builds, ensure every package includes wav-gate.mjs; select and license-review an actual Korean male and female bank independently (no redistribution without rights); native render an original fixture, audition and compare score/tempo/timing in Logic on the actual MacBook. Do not claim a gender model exists solely from registry labels.
- Exit: both approved models installed via one straightforward workflow, audible correct Korean singing, verified WAV timeline and Logic import, existing score regression tests and browser pairing pass.

## Milestone 2: daily composer workflow
Separate vocal lanes, rests/melisma/ties, tempo changes, clip start metadata, backing track playback, stem export; measured time-to-first-guide compared with manual recording. Explicitly reject unsupported arrangements instead of guessing.

## Milestone 3: multivoice production
Independent voice assignments, synchronized duet/ensemble renders, stems and mix, cancellation, retry and cache keyed to score/model revisions.

## Milestone 4: expression and quality
Model-supported pitch/vibrato/breath/dynamics controls, phrase rerender and listening review. No real-time promise until benchmarked.

## Release safeguards
No automatic main merge, production deployment, voicebank licensing claim or paid cloud API. Reconcile the divergent main; preserve current notation UI. Require native macOS/Windows testing and signing/packaging review before distribution. Maintain human-authored score and model provenance. Current status: SOURCE CHANGE + SYNTHETIC WAV TESTS; native singing, browser and Logic NOT VERIFIED.

## Stage 1 baseline and Stage 2 acceptance (2026-12-01)
Stage 1 technical baseline fixed at 4ac89ea3d6b7a18805684954c7d531c2089af041; seven workflows passed, actual Chiaki and AEGAEON Korean native/HTTP WAV succeeded. Audition, device, Logic and male production usage rights remain release gates, not completed.
Stage 2 candidate: retain global tempo and range offset; scale BPM 50–200% within 20–400; choose score measure range; load local PCM/float WAV backing; manual score-origin offset and tempo match acknowledgment, stereo mix at vocal sample rate, independent gains and clipping protection; export aligned dry PCM16 vocal plus optional tempo-only MIDI and manifest in ZIP; stale score/settings/model results invalidated. No automatic backing stretch, DAW remote control, meter/SMPTE automation, or external audio uploads. Source score is read-only in vocal panel. In-browser worker handles audio processing. Actual user device/Logic audition and workflow timing benchmark are deferred to final validation. Unit tests and end-to-end browser synthetic checks must pass before Stage 2 technical completion. Native engine unchanged; no merge/deploy.

## Stage 3 candidate (2026-12-01)
Stage 2 baseline 22f1b31707d4aac4e5a22d3d2aa6f2777e8d9a3a passed all seven workflows. Stage 3 adds 1–8 independently assigned voice tracks, explicit per-lane lyrics/chord policy, character names, model-capability-aware presets, pan/gain/mute/solo, sequential authenticated rendering, bounded in-memory LRU cache keyed to exact plan/model/style, cooperative stop-after-current cancellation, explicit retry using verified cached clips, preview with optional local backing, and score-origin aligned dry stems + stereo mix + tempo MIDI + credits/manifest ZIP. No partial ensemble export, no auto retry or cloud audio. Same-lane duplicate assignment is deliberate (unison/doubling); not automatic harmony composition. All-rest/no-lyric selected lanes rejected with an explicit error; use sung ranges or syllable fill. 256 MiB aggregate input/output budget, maximum eight tracks, 44.1 kHz PCM16. Stereo pan is channel balance with equal-power center compensation. Device audition, actual Logic import, model rights and commercial/religious usage are release gates. Actual native male/female returns are combined only in disposable CI and removed. No merge/deploy.

## Stage 4 candidate (2026-12-01)
Stage 3 all-green baseline 46544aa9c7b62aae4e1aa331511159b74fcb186d preserved. Stage 4 adds per-note session-only pronunciation (Hangul singing text, not phoneme-timing editor), editable 2–16 point pitch curve with linear/sine interpolation, cents and percent mapped to actual tempo-integrated milliseconds; note-specific vibrato length/period/depth/fades; breathiness/tension/pitch expressiveness only when the native model config advertises the corresponding predictor/embedding. All edits are validated again in buildUstx on the authenticated bridge, never mutate the MusicXML score, enter the render identity and invalidate stale audio. Individual character track editors use independent edit maps. Legacy engine clients are blocked from editing when noteEditVersion is absent. Export manifest includes note edits. Real CI verifies actual pitch and variance input sampling plus modified authenticated WAV; perceptual quality and exact pronunciation require device audition. No model weights, score or audio uploaded. No production release.
