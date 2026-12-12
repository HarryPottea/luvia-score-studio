#!/usr/bin/env python3
"""Assemble a private, unsigned Windows development fixture without touching V3."""
import argparse
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import shutil
import stat
import subprocess
import zipfile

ELECTRON_SHA = 'e7677a96d51a3c6f4eb6b3d9fc68600f50720e31b9d9ce2f5afab1bbe091348d'
SEED_SHA = '4bde2e10d77e8349658561b9ca58948c40f29f1ba40dbd294a5868edcd71801b'
ROOT = Path(__file__).resolve().parents[2]

def sha(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

def member(name):
    p = PurePosixPath(name)
    if (not p.parts or p.is_absolute() or '..' in p.parts or '\\' in name
            or ':' in name or any(i.endswith(('.', ' ')) for i in p.parts)):
        raise ValueError(f'unexpected archive path: {name}')
    return p

def transfer(z, row, target, expected=None, max_bytes=192 * 1024 * 1024):
    if row.is_dir():
        return
    mode = row.external_attr >> 16
    if stat.S_ISLNK(mode) or row.file_size > max_bytes:
        raise ValueError('invalid input archive entry')
    if expected and row.file_size != expected['bytes']:
        raise ValueError('incorrect seed length')
    target.parent.mkdir(parents=True, exist_ok=True)
    with z.open(row) as src, target.open('xb') as dst:
        shutil.copyfileobj(src, dst)
    if expected and sha(target) != expected['sha256']:
        raise ValueError('incorrect seed hash')

def main():
    ap = argparse.ArgumentParser()
    for name in ['--electron', '--packer', '--site', '--out']:
        ap.add_argument(name, type=Path, required=True)
    source = ap.add_mutually_exclusive_group(required=True)
    source.add_argument('--seed', type=Path)
    source.add_argument('--native-stage', type=Path)
    ap.add_argument('--revision', required=True)
    a = ap.parse_args()
    if (a.seed and sha(a.seed) != SEED_SHA) or sha(a.electron) != ELECTRON_SHA:
        raise ValueError('trusted inputs changed')
    if not a.packer.is_file() or not all(a.site.joinpath('assets/jwoo-prepared-preview', n).is_file() for n in ('renderer.wasm','timing.wasm','worklet.js','timing-patch-mixer.js','continuous-worklet.js')):
        raise ValueError('prepared assets missing')
    if len(a.revision) != 40 or any(c not in '0123456789abcdef' for c in a.revision):
        raise ValueError('an exact git SHA is required')
    if a.native_stage:
        import os
        if os.name != 'nt' or os.getenv('CI') != 'true' or os.getenv('RUNNER_ENVIRONMENT') != 'github-hosted' or a.out.resolve() != (Path(os.environ['RUNNER_TEMP']) / 'jwoo-prepared-win').resolve():
            raise ValueError('Fresh stage is hosted-only')
        if subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip() != a.revision or a.revision != os.environ['GITHUB_SHA']:
            raise ValueError('Fresh stage commit mismatch')
        if a.site.joinpath('candidate-revision.txt').read_text().strip() != a.revision:
            raise ValueError('Review site revision mismatch')
    if a.out.exists():
        raise ValueError('select a new output directory')
    electron = a.out / 'Electron'
    payload = a.out / 'JwooPayload'
    app = a.out / 'App'
    a.out.mkdir()
    try:
        with zipfile.ZipFile(a.electron) as z:
            for row in z.infolist():
                transfer(z, row, electron / member(row.filename), max_bytes=256 * 1024 * 1024 if row.filename == "electron.exe" else 192 * 1024 * 1024)
        if a.native_stage:
            for part in ('engine','runtime','licenses'):
                source = a.native_stage / part
                if not source.is_dir() or source.is_symlink() or any(p.is_symlink() for p in source.rglob('*')):
                    raise ValueError('invalid fresh native stage')
                shutil.copytree(source, payload / part)
        else:
            with zipfile.ZipFile(a.seed) as z:
                manifest_name = next(row.filename for row in z.infolist() if row.filename.endswith('/J-WOO-PACKAGE-MANIFEST.json'))
                base = str(member(manifest_name).parent)
                manifest = {m['path']: m for m in json.loads(z.read(manifest_name))['files']}
                prefix = 'resources/JwooPayload/'
                for row in z.infolist():
                    name = str(member(row.filename))
                    local = name.removeprefix(base + '/')
                    if row.is_dir() or not local.startswith(prefix):
                        continue
                    relative = local.removeprefix(prefix)
                    if relative.startswith(('engine/', 'runtime/', 'licenses/')):
                        transfer(z, row, payload / member(relative), manifest[local])
        code = subprocess.check_output(['git', 'archive', '--format=zip', a.revision, 'desktop/main.cjs',
            'desktop/policy.cjs', 'desktop/preload.cjs', 'desktop/package.json', 'src', 'vocal-engine', 'package.json'], cwd=ROOT)
        with zipfile.ZipFile(io.BytesIO(code)) as z:
            for row in z.infolist():
                p = member(row.filename)
                if row.is_dir() or str(p).startswith('vocal-engine/review-site/'):
                    continue
                target = app / p.name if p.parts[0] == 'desktop' else payload / p
                transfer(z, row, target)
        shutil.copyfile(a.packer, payload / 'engine/pack-world-features.exe')
        shutil.copytree(a.site, payload / 'vocal-engine/review-site')
        for required in ['Electron/electron.exe', 'Electron/resources/default_app.asar', 'App/main.cjs',
                         'JwooPayload/runtime/node.exe', 'JwooPayload/engine/JwooRender.exe',
                         'JwooPayload/engine/jwoo_world_analysis.exe', 'JwooPayload/engine/pack-world-features.exe']:
            if not (a.out / required).is_file():
                raise ValueError(f'missing {required}')
        fixture = subprocess.check_output(['git','show',a.revision+':research/live-audio/J-WOO-Prepared-Test-Signal.musicxml'],cwd=ROOT)
        (a.out / 'J-WOO-Prepared-Test-Signal.musicxml').write_bytes(fixture)
        launcher = (
            '@echo off\r\nsetlocal\r\nset "JWOO_DESKTOP_DEV_PREPARED=1"\r\n'
            'set "JWOO_DESKTOP_DEV_PAYLOAD=%~dp0JwooPayload"\r\n'
            '"%~dp0Electron\\electron.exe" "%~dp0App"\r\n'
        )
        (a.out / 'Start-Prepared-Preview.cmd').write_bytes(launcher.encode('ascii'))
        (a.out / 'READ-FIRST.txt').write_text(
            'J-WOO Prepared Preview development candidate. Not an installer.\n'
            'Windows x64 only. Native launch, audio latency and acceptance are UNVERIFIED.\n'
            'Extract to a NEW folder. Do not overwrite the previous J-WOO package.\n'
            'Close the previous J-WOO app first (same loopback ports). Run Start-Prepared-Preview.cmd.\n'
            'Uses separate development settings and does not include any model or personal files.\n'
            'Open J-WOO-Prepared-Test-Signal.musicxml, select the built-in test signal, and click Generate Vocal WAV. No model installation is needed.\n'
            'Test a copy of your score. Mono PCM16, 0.5–30 seconds supports full live preview.\n'
            'Long-song playback preloads consecutive bounded 12-second analysis windows. A distant seek outside the active window stops playback; start again at the cursor.\n'
            'Hosted verification is not physical playback acceptance. Use the included acceptance guide.\n'
            'Source revision: ' + a.revision + '\n', encoding='utf-8')
        (a.out / 'J-WOO-STAGE5-ACCEPTANCE.md').write_bytes(subprocess.check_output(['git','show',a.revision+':docs/J-WOO-STAGE5-ACCEPTANCE.md'],cwd=ROOT))
        manifest = [{'path': str(p.relative_to(a.out).as_posix()), 'bytes': p.stat().st_size, 'sha256': sha(p)}
                    for p in sorted(a.out.rglob('*')) if p.is_file()]
        (a.out / 'J-WOO-DEV-MANIFEST.json').write_text(json.dumps(
            {'platform': 'win32-x64', 'revision': a.revision, 'nativeAcceptance': False, 'eligibleForDelivery': False, 'signature': 'unsigned', 'files': manifest}, indent=2) + '\n')
        print(json.dumps({'files': len(manifest), 'bytes': sum(x['bytes'] for x in manifest), 'nativeAcceptance': False}))
    except BaseException:
        shutil.rmtree(a.out)
        raise

if __name__ == '__main__':
    main()
