# J-WOO Stage 5 acceptance preparation (candidate only)

Scope authorized on 2026-12-12: Korean singing listening deferred to final physical acceptance. Preserve current released Desktop and default web build. Base verified Stage 4: dedcbc736c4b1cbf68355f1b8a0c63964f5010c7 / Actions 48922780322, 609 tests, 3/3 hosted arm64 protected PCM/split. No final acceptance claim.

## Automated gates (exact candidate revision)

- Native regression Linux / Windows / arm64 Mac, default web build.
- Arm64 native prepared app: previous Stage 3/4 trials retained; third includes draft session save/restore (immutable source digest, protected pitch and timing history, no /tune or /timing during save or restore) and bounded long 48 s source at two distant positions. Test generated signal is not Korean singing.
- Windows x64: freshly built native engine/analyzer/packer, same exact candidate review site; pinned stock Electron archive; separate hosted staging tree and manifest; real app launch, same strict PCM/render/save/restore/long gates. Site-only intermediate build artifact expires in one day. No model, user content, credentials, or executable delivery artifact uploaded.
- Dirty-session support opt-in only; legacy sessions with full WAV continue to work. Reject stale timing output without its corresponding pitch output. Draft sessions may not open in older builds; never overwrite the prior project or package.
- Long prepared monitoring is bounded (12 s around cursor, full <=30 s, range <=30 s). Distant seek closes/restarts preview. Continuous long-song streaming and latency remain open, not accepted by bounded tests.

## Required physical acceptance (Windows x64 + Apple Silicon Mac)

Use separately installed/staged, hash-pinned candidate, no existing profile overwrite. Mac user delivery blocked by stock development bundle seal, signing/notarization not performed. Do not bypass Gatekeeper. Windows staging is hosted-only and unsigned; no user-ready delivery yet. Test only an authorized clean Korean dry vocal or a licensed existing model and a copy of a score; no external upload without consent.

| ID | Procedure | Pass criterion |
|---|---|---|
| D01 | Record OS, CPU, RAM, audio device/sample rate/buffer, revision and file checksums; launch isolated candidate with normal security | correct commit; ordinary profile and previous package untouched |
| D02 | Same Korean phrase and output configuration in baseline and candidate; compare Melodyne if installed/licensed | log equivalent tests; no claim of identical quality or unsupported measurement |
| D03 | At least 20 edits each for center, drift and modulation; record mouse gesture/UI frame/audio loopback separately | UI <=2 display frames, physical wired output p95 <=50 ms on each OS; no unexpected clicks/gaps; report raw data and p95 |
| D04 | Pitch/formant/gain + length shorten and lengthen, move, split, undo/redo, repeat and backing | no automatic full WAV generation in prepared preview, correct latest PCM and playback; test original/edited and protected note boundaries |
| D05 | A/B listen to Korean initials, codas, breath, liaison, sustained vowels and split seam; include short/long notes, quiet and loud phrases | reviewer confirms intelligibility and no unwanted consonant loss, clicks or unnatural transitions; record pass/fail and timestamps, review uncertain suggestions manually |
| D06 | Long >=48 s source, repeated edits and seeking; loop/mix; at least 10 min operation | no crash, no unexpected silence, no unbounded growth; continuous long preview explicitly tested, bounded restart is not continuous |
| D07 | Save draft, quit, disconnect internet (loopback remains), relaunch and restore; edit, audition and export | source and history exact; no external dependency for installed local model, no auto-render before export; correct backing and final bytes |
| D08 | Export Logic bundle; open in actual Logic Pro on Mac with tempo map and WAV at score origin | correct sample rate, length, tempo and placement; actual playback and import verified |
| D09 | Verify original project and old package unaffected; reopen default app after candidate exit | no regression or profile overlap, no ports left open |

Every gate records PASS/FAIL/NOT_RUN with commit, OS, evidence paths and reviewer. Human listening, actual wired output, Logic import and full offline hardware tests cannot be replaced by hosted jobs. No signing, release, deployment, merge, or installation authorized by this document. Final acceptance stays incomplete until all required criteria are met.

## Continuous transport / acceptance archive update

Candidate-only continuous playback uses two bounded 12-second overlapping feature slots, on a common 40 ms/128-sample lattice. The next slot is prepared asynchronously; the audio graph blends a same-time quantum on handoff and rejects underflow or stale revisions rather than claiming a successful silent playback. Distant seeks beyond the active slot still require a restart, range loops remain bounded. Long native test requires one graph through the 48-second end, strict captured sample continuity, unchanged dry samples, a cross-window shortened note and a later live gain edit; only a successful exact-revision log proves this. Physical audio latency, actual singing, timing quality and 10-minute stress remain pending.

Repository is public. Do not upload executable acceptance archives as Actions artifacts or Releases. Both CI jobs construct and re-read internal archives after the strict trials, verify every manifest path/hash and record SHA-256/bytes; ephemeral runner contents are not a retained user download. Mac runtime seal issue remains: hosted-only exception is NOT authorization for signing/quarantine changes or user delivery. Windows unsigned package must be transferred via a user-authorized private channel or rebuilt locally; Mac requires a verified deliverable runtime/signing route. Old user packages and default site remain intact.
