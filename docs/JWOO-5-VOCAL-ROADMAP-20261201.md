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
