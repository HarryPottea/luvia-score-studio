# Official OpenVPI dependency, private compatibility test only. No artifact redistribution.
# Publisher terms: https://openvpi.github.io/vocoders/ (CC BY-NC-SA 4.0;
# synthesis of commercial work not constrained; commercial product integration conditions apply).
import hashlib, pathlib, shutil, stat, sys, urllib.request, zipfile
URL="https://github.com/openvpi/vocoders/releases/download/pc-nsf-hifigan-44.1k-hop512-128bin-2025.02/pc_nsf_hifigan_44.1k_hop512_128bin_2025.02.oudep"
HASH="ba7d43142d41f6900c8264b5662ca7125a50feb8760bb8b9615c61a8f5e6902e"
SIZE=52760610
if len(sys.argv)!=2: raise ValueError("Isolated output directory required")
target=pathlib.Path(sys.argv[1])
if not target.is_absolute() or target.exists(): raise ValueError("New absolute path required")
archive=target.with_suffix(".oudep")
h=hashlib.sha256(); n=0
try:
    with urllib.request.urlopen(URL,timeout=60) as response,archive.open("xb") as output:
        while True:
            b=response.read(1024*1024)
            if not b: break
            n+=len(b)
            if n>SIZE: raise ValueError("Package size")
            h.update(b);output.write(b)
    if n!=SIZE or h.hexdigest()!=HASH: raise ValueError("Package digest mismatch")
    with zipfile.ZipFile(archive) as z:
        entries=z.infolist()
        if len(entries)>100 or sum(x.file_size for x in entries)>250*1024*1024: raise ValueError("Package limit")
        names=set()
        for x in entries:
            raw=x.filename.replace("\\","/")
            p=pathlib.PurePosixPath(raw)
            if p.is_absolute() or any(t in ("..",".") or ":" in t for t in p.parts) or stat.S_ISLNK(x.external_attr>>16) or raw.casefold() in names: raise ValueError("Unsafe archive")
            names.add(raw.casefold())
        configs=[x for x in entries if pathlib.PurePosixPath(x.filename).name=="vocoder.yaml"]
        if len(configs)!=1: raise ValueError("Expected one vocoder configuration")
        prefix=str(pathlib.PurePosixPath(configs[0].filename).parent)
        prefix="" if prefix=="." else prefix+"/"
        target.mkdir(mode=0o700)
        for x in entries:
            if x.is_dir() or not x.filename.startswith(prefix): continue
            rel=pathlib.PurePosixPath(x.filename[len(prefix):])
            if rel.suffix.lower() not in (".yaml",".yml",".onnx",".txt",".md",".json",".license",""): raise ValueError("Unexpected dependency file type")
            dest=target.joinpath(*rel.parts)
            dest.parent.mkdir(parents=True,exist_ok=True)
            with z.open(x) as source,dest.open("xb") as output: shutil.copyfileobj(source,output)
        if not (target/"vocoder.yaml").is_file() or not list(target.rglob("*.onnx")): raise ValueError("Incomplete vocoder")
    print("OFFICIAL_VOCODER_VERIFIED sha256="+HASH+" bytes="+str(n)+" credit=OpenVPI license=CC-BY-NC-SA-4.0")
finally:
    # The hash-verified archive is retained only in the disposable CI workspace
    # for the same native dependency installer used on user devices.
    if not (target/'vocoder.yaml').is_file() and archive.exists(): archive.unlink()
