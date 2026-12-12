"""Check the private Mac staging tree before any later duty to deliver it."""
import hashlib
import json
import sys
from pathlib import Path
root = Path(sys.argv[1]).resolve(strict=True)
revision = sys.argv[2]
signature = sys.argv[3]
assert signature in {'verified', 'upstream-dev-no-resource-seal'}
manifest = root / 'J-WOO-DEV-MANIFEST.json'
assert not manifest.exists()
paths = [
    'Electron.app/Contents/MacOS/Electron', 'Start-Prepared-Preview.command',
    'App/main.cjs', 'App/preload.cjs', 'App/policy.cjs', 'App/package.json',
    'JwooPayload/runtime/node', 'JwooPayload/engine/pack-world-features',
    'JwooPayload/engine/jwoo_world_analysis', 'JwooPayload/engine/JwooRender',
    'JwooPayload/vocal-engine/desktop-bootstrap.mjs',
    'JwooPayload/vocal-engine/review-site/assets/jwoo-prepared-preview/renderer.wasm',
    'JwooPayload/vocal-engine/review-site/assets/jwoo-prepared-preview/timing.wasm',
    'JwooPayload/vocal-engine/review-site/assets/jwoo-prepared-preview/timing-patch-mixer.js',
    'JwooPayload/vocal-engine/review-site/assets/jwoo-prepared-preview/continuous-worklet.js',
    'J-WOO-Prepared-Test-Signal.musicxml',
]
for p in paths:
    file = root / p
    assert file.is_file() and not file.is_symlink() and file.stat().st_size > 0, p
rows = []
for p in sorted(root.rglob('*')):
    rel = p.relative_to(root)
    if p.is_symlink():
        assert rel.parts[0]=='Electron.app', rel
        target = p.readlink()
        assert not target.is_absolute() and p.resolve(strict=True).is_relative_to(root / 'Electron.app'), rel
        rows.append({'path': rel.as_posix(), 'symlink': str(target)})
    elif p.is_dir():
        continue
    else:
        assert p.is_file(), rel
        assert p.name not in {'.env', 'bridge.key', 'models.local.json', 'models.managed.json', 'browser-session.json'}, rel
        assert p.suffix.lower() not in {'.onnx', '.pth', '.ckpt', '.safetensors', '.wav', '.mp3', '.ogg', '.jwoo'}, rel
        with p.open('rb') as f:
            sha = hashlib.file_digest(f, 'sha256').hexdigest()
        rows.append({'path': rel.as_posix(), 'sha256': sha, 'bytes': p.stat().st_size})
with manifest.open('x') as f:
    json.dump({'platform':'darwin-arm64','revision':revision,'nativeAcceptance':False,'electronBundleSignature':signature,'eligibleForDelivery':False,'files':rows}, f, indent=2)
print('MAC_PREPARED_DEV_STAGE_OK', revision, len(rows), 'physical=false')
