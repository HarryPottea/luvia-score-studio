# J-WOO 5.2 / Stage 3 source boundary

Status: incomplete. Existing technical compatibility does not establish authorized automatic supply.

- Chiaki v1.7: retain existing immutable official Hugging Face archive and existing credit/terms consent.
- AEGAEON (UTAU PLUS): publisher page https://mage-p.weebly.com/aegaeon.html links MediaFire, and confirms Korean support. The previously tested archive was 526200550 bytes, SHA-256 83e209f9b0fc6e91eac8eb114762646304baef14123b062af1688bb9948870cc. Historical compatibility tests are evidence of rendering only.
- https://www4.mediafire.com/policies/terms_of_service.php prohibits automated retrieval using robots or similar devices. Do not scrape the landing page or reuse an ephemeral CDN link. Existing historical compatibility scripts are not an approved supply mechanism. New native builds stop that path.
- Request from the publisher an approved direct artifact host/download interface, terms for automated installation by each private user, output-use scope (including music guides and potential commercial works), attribution, and permission to use any needed dependencies. Do not mirror or bundle model weights without permission.
- OpenVPI community vocoder: https://openvpi.github.io/vocoders/ describes CC BY-NC-SA 4.0 and integration conditions. Preserve exact credit and license disclosures before enabling it.
- A new candidate requires exact archive size, SHA-256, dependency pins, permitted redirect hosts, version-specific user consent, safe installation, actual same-score Korean render on ARM64 Mac / Intel Mac / Windows, and management regression. A substitute model is not the selected AEGAEON until explicitly accepted.

## Lifecycle gates
- Explicit confirmation; authenticated loopback only; serialize against render and install.
- New versions install alongside old versions rather than overwriting them.
- Remove only the exact catalog-owned bank. Retain changed/unverified data and shared dependencies. Never label uncertain cleanup as disk reclamation.
- Refresh the native catalog after removal, invalidate removed voice output, preserve unrelated data and prior project files.
- No release, external outreach or actual user-profile change authorized by these candidate tests.
