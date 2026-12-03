# J-WOO 5.2 / Stage 1 / Private-use installation

Decision: 2026-12-03 KST, owner approved no paid Apple Developer membership. Apple Developer ID and notarization are moved to a future commercial-distribution gate. This is not public release authorization.

## Acceptance (Stage 1)

- Hosted clean ARM64 Mac, Intel Mac, and Windows x64: native build, authorized pinned Chiaki installation, actual Korean WAV gate, duplicate install protection, credential/registry preservation, package install/relaunch.
- Existing browser installer and reconnection tests and full regression suite pass.
- Measured engine package size and observed install workspace peak; do not lower the conservative storage reserve solely from sampled data.
- Mac private candidate: ad hoc bundle signing, strict recursive signature check before and after copying from DMG, deliberately altered resource rejected, portable SHA-256 sidecar verified, installed launcher/native integration passes.
- No Gatekeeper disabling, SIP changes, quarantine removal, or automatic security overrides.
- Physical Mac user consent and browser local-network permission are not proven by CI; perform at the final device acceptance stage before any release. Do not claim a frictionless first launch, Developer ID, or notarization.

## Private test package: macOS

1. Obtain the exact reviewed candidate DMG and its independently confirmed SHA-256 from the authorized project owner or CI run. A checksum downloaded from the same untrusted source does not establish publisher identity.
2. In Terminal, run `shasum -a 256 "downloaded-candidate.dmg"` and compare the full digest before mounting. Stop on any mismatch.
3. Mount the verified image, copy the app to Applications, and open the app. If macOS refuses, stop and review the source and the warning with the project owner. Do not bypass a malware or damaged-app warning.
4. Only for the personally reviewed private app, macOS may offer an app-specific confirmation under System Settings > Privacy & Security, as documented by Apple. If not offered or denied by policy, stop. Never change the system-wide security policy.
5. Open J-WOO in the supported browser, approve local-network access if requested and approve pairing in the local engine. Do not enter an access key into an unrelated website.
6. Use Voice Library to install the available official model after reviewing its terms. Reopening the app must preserve the existing managed profile.

Ad hoc signatures detect modifications to the sealed app but do not prove the publisher's identity. No signing credentials are required or requested. This artifact is a private test candidate, not notarized, not distributed automatically, and not an authorized public release.

References: https://support.apple.com/en-us/102445 ; https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution
