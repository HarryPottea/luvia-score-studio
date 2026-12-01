# J-WOO 5.1 / Stage 0 feasibility
Baseline: e8d3ef548e308838a7aee17b1d0713f500b94c3f. Isolated candidate only. No merge, release, deployment, production changes or actual model distribution.
## Evidence
- 2026-12-01: official CHIAKI model card https://huggingface.co/chiakic/chiaki-diffsinger describes v1.7 and version-tagged resolve URLs. Official main ZIP metadata https://huggingface.co/chiakic/chiaki-diffsinger/blob/main/Chiaki.zip reports SHA256 c948c1faad088fad358a7227018a7d096d530cbf86840b53eb606278f9eb8cd9. This differs from 5.0 pinned archive; do not replace without full download, exact byte count, hash, native render and terms review. Tag URL is a candidate, not a tested download. Terms https://chiaki.ch/en/character/chiaki allow embedding under conditions; credits/version/terms required, no standalone redistribution; notify creator for paid product.
- AEGAEON official https://mage-p.weebly.com/aegaeon.html links MediaFire; no stable direct supported API or project-specific rights verified. Do not scrape for production or substitute a female pitch shift.
- Local Linux extraction of existing Windows Beta server source: seven HTTP checks passed with a synthetic empty renderer. Headless Chromium navigation blocked by environment administrator policy; external download DNS blocked. No attempt to bypass these restrictions. New repeatable test uses a synthetic HTTP backend; execution status independent of previous probe.
- https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access : HTTPS public site to localhost requires browser permission. Prior local-origin test is not proof of public-origin compatibility. Test actual supported browsers with normal settings.
- https://v2.tauri.app/distribute/ and https://v2.tauri.app/plugin/updater/ : packaging and signed updates documented, not built here.
## Stage 0 gates
1. Official pinned female archive download and native clean-profile install + validated real render on Windows/macOS.
2. Stable authorized male source + rights (including intended commercial/religious usage) + corresponding native real render.
3. HTTPS browser-to-loopback normal permission, deny/revoke/reconnect; no disabled security or manual key.
4. Windows EXE and macOS app/DMG packaging + normal install/uninstall, existing data preserved; signing identities required for release.
5. Failure injection: bad hash, interruption, disk full, cancellation, failed probe, restart; preserve prior registry and models. Resume only when server supports validated range/validator, otherwise automatic restart with transparent status.
6. Signed update reject invalid signatures and version mismatch; rollback tested. No secrets in repo.
State: BLOCKED / INCOMPLETE. Only local HTTP boundary evidence and official source metadata verified. No claim that installation or OS packaging has passed. Stage 1 implementation not released.

## CI evidence at 4b1171785a1278753e0081556a68c2e0fac2b4b9
- Windows x64 job 142600132162: pinned download 451343533 bytes, 81 installed files, wrong hash rejected, duplicate preserved; real validated WAV 185052 bytes, SHA256 f017bf68930f3b8c3d8f787e608d08afc995f53ad9afa9a4332634b6cc4773cf.
- Apple Silicon job 142600132772: same archive and install gates, real validated WAV 185052 bytes, SHA256 833be34ff475e81d7c5e1d8301f4a6660446ed6ad27484409362252a70c94370; prior real male/female gates also passed. DMG verified after transient retry.
- Intel macOS job 142600132089: identical download/hash and installation passed; native Korean phoneme/phrase validation failed after about 120 seconds, exact cause unknown. No claim of Intel render compatibility. Add opt-in bounded upstream exception type/stack and phoneme state telemetry; keep exact fixture, native guard, and both architectures. No replacement audio, no increased timeout or weakened acceptance. Release still blocked.
