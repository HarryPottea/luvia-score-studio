#!/usr/bin/env python3
"""Hosted-only acceptance archive evidence. No distribution, signing, or installer."""
import hashlib,json,os,sys,tarfile,zipfile
from pathlib import Path,PurePosixPath

def digest(file):
    with file.open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()

def content_digest(f):
    return hashlib.file_digest(f,'sha256').hexdigest()

def main():
    root=Path(sys.argv[1]).resolve(strict=True); out=Path(sys.argv[2]).resolve()
    revision=os.environ['GITHUB_SHA']; temp=Path(os.environ['RUNNER_TEMP']).resolve()
    if os.environ.get('CI')!='true' or os.environ.get('RUNNER_ENVIRONMENT')!='github-hosted' or root.parent!=temp or out.parent!=temp or out.exists():
        raise ValueError('Hosted isolated archive only')
    manifest=root/'J-WOO-DEV-MANIFEST.json'; meta=json.loads(manifest.read_text(encoding='utf-8'))
    if meta['revision']!=revision or meta['nativeAcceptance'] is not False or meta['eligibleForDelivery'] is not False:
        raise ValueError('Manifest scope')
    mac=meta['platform']=='darwin-arm64'
    if root.name!=('jwoo-prepared-mac' if mac else 'jwoo-prepared-win') or not mac and meta['platform']!='win32-x64':
        raise ValueError('Unexpected platform')
    rows={r['path']:r for r in meta['files']}
    if len(rows)!=len(meta['files']):raise ValueError('Duplicate manifest path')
    actual={p.relative_to(root).as_posix() for p in root.rglob('*') if p.is_symlink() or p.is_file()}
    if actual!=set(rows)|{manifest.name}:raise ValueError('Manifest file set changed')
    for name,r in rows.items():
        rel=PurePosixPath(name);file=root/name
        if rel.is_absolute() or '..' in rel.parts or '\\' in name or ':' in name:raise ValueError('Unsafe archive path')
        if file.name in {'.env','bridge.key','models.local.json','models.managed.json','browser-session.json'} or file.suffix.lower() in {'.onnx','.pth','.ckpt','.safetensors','.wav','.mp3','.ogg','.jwoo'}:raise ValueError('Sensitive/runtime media in archive')
        if 'symlink' in r:
            if not mac or not file.is_symlink() or str(file.readlink())!=r['symlink'] or not file.resolve(strict=True).is_relative_to(root/'Electron.app'):raise ValueError('Symlink mismatch')
        elif file.is_symlink() or file.stat().st_size!=r['bytes'] or digest(file)!=r['sha256']:raise ValueError('Hash mismatch: '+name)
    if mac:
        if out.suffixes!=['.tar','.gz']:raise ValueError('Mac archive extension')
        with tarfile.open(out,'x:gz',compresslevel=3,dereference=False) as z:
            for name in sorted(actual):z.add(root/name,arcname=name,recursive=False)
        with tarfile.open(out,'r:gz') as z:
            members=z.getmembers()
            if {m.name for m in members}!=actual or len(members)!=len(actual):raise ValueError('Archive file set')
            for m in members:
                r=rows.get(m.name)
                if r and 'symlink' in r:
                    if not m.issym() or m.linkname!=r['symlink']:raise ValueError('Archived symlink mismatch')
                else:
                    with z.extractfile(m) as f:
                        if content_digest(f)!=(r['sha256'] if r else digest(manifest)):raise ValueError('Archived file hash mismatch')
    else:
        if out.suffix!='.zip':raise ValueError('Windows archive extension')
        with zipfile.ZipFile(out,'x',compression=zipfile.ZIP_DEFLATED,compresslevel=3,allowZip64=True) as z:
            for name in sorted(actual):z.write(root/name,name)
        with zipfile.ZipFile(out) as z:
            if set(z.namelist())!=actual or len(z.namelist())!=len(actual):raise ValueError('Archive file set')
            for name in z.namelist():
                with z.open(name) as f:
                    if content_digest(f)!=(rows[name]['sha256'] if name in rows else digest(manifest)):raise ValueError('Archived file hash mismatch')
    print('STAGE5_ACCEPTANCE_ARCHIVE_VERIFIED',json.dumps({'platform':meta['platform'],'revision':revision,'files':len(actual),'bytes':out.stat().st_size,'sha256':digest(out),'physical':False,'delivery':False,'signature':meta.get('electronBundleSignature',meta.get('signature'))}))
if __name__=='__main__':main()
