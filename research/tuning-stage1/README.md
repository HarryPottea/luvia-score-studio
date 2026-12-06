# J-WOO 5.4 stage 1 — audio-domain tuning lab

Baseline: 5.3 candidate aa3ae2e9c92b6de1b81c2a5a1b7fff85c30f0ede (not production). Scope is research; no UI, public deployment, user installation, production model/profile mutation, or automatic AI regeneration on edits.

## Candidates and provenance
- Signalsmith Stretch pinned 88061fd4eda56a2353c5d65c74aa3f4ccf76f9da, Linear pinned 7bb1c8f36794d6980080ce817c91f8da8fe56a66. Official C++ implementation: https://github.com/Signalsmith-Audio/signalsmith-stretch. MIT; preserve notices and audit transitive licenses before shipping. WASM/AudioWorklet release exists but latency/packaging not proven by native lab.
- WORLD, modified BSD, https://github.com/mmorise/World; Python wrapper pyworld 0.3.5, https://pypi.org/project/pyworld/0.3.5/ (research-only Python environment). F0, spectral envelope, aperiodicity manipulation. No claim of original waveform fidelity when resynthesized; original PCM bypass on neutral edit.
- Rubber Band https://breakfastquay.com/rubberband/ is GPL/commercial licensing. Excluded from this comparison to avoid committing to licensing or paying for a license without authorization. No assumption that either engine reproduces Melodyne algorithms.

## Reproducible trial
Run new workflow on isolated hosted Windows x64, macOS ARM and Intel. Existing approved official model acquisition and disposable CI profile; actual Korean multi-note 10 s fixture synthesized once per TIGER v106 and Chiaki v1.7; WAV/hash and note time anchors. No model or audio artifact publication; only numerical JSON reports. All edits process the existing PCM without calling AI again. Pitch tests 0/+25/+100/-100 cents, time-varying 5 Hz modulation and drift corrections, formant +2 semitones, stretch 1.2x. Modulation and drift cases are prescribed curves, not yet the stage-2 analysis of existing note modulation/drift. Report separate native processing time, 3x isolated note offline processing and 180s repeated-real-fixture block analysis; these are not UI latency or continuous song proof. Record both F0-based pitch errors and independent constrained autocorrelation proxy, voiced coverage, duration, clipping, spectral-envelope RMSE, exact PCM bypass and input hash. Spectral envelope difference is not perceptual quality or proof of phoneme preservation. World blending uses original unvoiced samples on equal-duration edits; verify seam/transient quality later.

## Stage 1 closure — 2026-12-06

Decision: **COMPLETE_TECHNICAL / ENGINE_SELECTED** (1 of 7 stages, 14.3%). The user approved moving actual human audition and physical-machine acceptance to stage 7 instead of requiring a separate research-tool installation. This is a change to the acceptance schedule, not a claim of perceptual quality or a waiver of release tests.

### Immutable evidence
- Tested source: ea2a404427fe3fe9735a715071550bb32d0ac9c7.
- Run https://github.com/HarryPottea/luvia-score-studio/actions/runs/47609354272, completed success, 3/3 native hosted OS jobs (Windows x64, macOS ARM, macOS Intel).
- Six actual native model/OS combinations: TIGER v106 and Chiaki v1.7. Six 10-second and six distinct 60-second fixture reports, 96/96 short processing cases without error, 18/18 long-case objective gates true, six local listening packs with nine files each verified by the test harness. Audio and voice models not uploaded. Reports: Windows artifact 15970349799; Mac ARM 15971172639; Mac Intel 15971147906.
- Neutral PCM exact in all six combinations for both engines. Source hashes unchanged, zero AI resynthesis calls during tuning, no measured clipping in tested cases.
- Both engines meet fixed shift median absolute error <=5 cents and >=90% voiced coverage on every short fixed-shift case. WORLD 1.04–1.82 cents, Signalsmith 1.71–3.49 cents. Modulation WORLD 1.10–1.86 cents, Signalsmith 7.48–8.26 cents; drift WORLD 1.04–1.78 cents, Signalsmith 2.56–3.18 cents. These are ranges of per-case median errors, not maximum sample errors. Constrained independent autocorrelation and envelope metrics are quality proxies, not listening.
- Maximum isolated-note offline processing times after analysis: WORLD 95.6 ms, Signalsmith 51.2 ms (target <=200 ms); maximum 10-second edited fixture times WORLD 713.1 ms, Signalsmith 190.2 ms (target <=2000 ms). Repeated 180-second fixture blockwise F0 analysis 2.39–5.22 s (target <=15 s); not continuous 180-second song analysis, not full spectral analysis or UI latency.
- Long 60-second tests: WORLD variable-pitch 1.44–3.81 s with median error 1.23–1.92 cents (p95 8.25–17.93 cents); Signalsmith constant pitch / time stretch 0.30–0.97 s. Correct sample counts and >=90% voiced coverage, no clipping. Combined sampled peak RSS 619–942 MB decimal, 25 ms sampling, includes Python analysis plus child process; not per-engine peak nor guaranteed memory ceiling.

### Technical selection
Adopt a hybrid architecture:
1. WORLD: primary actual F0 / voiced-unvoiced analysis and spectral analysis; precise pitch curves, center, modulation and drift. Its measured variable-pitch accuracy is stronger. Formant-envelope editing remains a candidate feature, not perceptually validated.
2. Signalsmith Stretch: duration/timing and faster waveform-domain processing; may provide low-latency previews subject to later UI tests. Do not use it as the sole precise modulation renderer (measured median error exceeds the 5-cent target).
3. J-WOO: immutable original PCM, source hash, time/score mappings, edit parameters, per-region caches and versioned output. Neutral edits bypass processing. Avoid cumulative destructive processing. Combined pitch+timing order, transitions and cache invalidation require subsequent integration testing.

This selects the development architecture, not a fully implemented integrated product. The comparative lab uses Python/PyWORLD and C++; the eventual production adapter and dependency packaging are not yet built. Preserve MIT/modified BSD notices and verify transitive/model distribution terms before release. Optimize bounded chunks and seam handling: measured full-buffer RSS is high. Do not promise a continuous real-time workload based on offline timings.

### Stage 7 mandatory gates (not waived)
Human audition on representative actual male/female vocal phrases: Korean consonants/vowels, naturalness, artifacts, formants/timbre, note joins, pitch/time A/B comparison. Physical Mac/Windows UI responsiveness, combined edit quality, export and installation acceptance, continuous song/resource tests and regression. No production deployment without passing applicable release gates. Current human audition NOT_RUN, physical-device acceptance NOT_RUN, integrated hybrid pipeline NOT_RUN, release NOT_AUTHORIZED. Stage 1 completion is scoped to revised technical research acceptance. Stage 2 actual waveform analysis and UI mapping is the next separate development stage.

This closure is documentation-only; no DSP code or tests changed after the tested source commit.
