"""Read-only public release inspection. No redistribution or automatic enablement."""
import hashlib, json, os, pathlib, re, stat, tempfile, urllib.parse, urllib.request, zipfile

if os.environ.get("CI") != "true":
    raise SystemExit("Disposable CI inspection only")
owner_repo = "spicytigermeat/tiger_diffsinger"
tag = "v106"
api = "https://api.github.com/repos/" + owner_repo + "/releases/tags/" + tag
allowed = {"api.github.com", "github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"}
def safe(url):
    p = urllib.parse.urlsplit(url)
    return p.scheme == "https" and p.hostname in allowed and not p.username and not p.password and not p.port
class Redirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not safe(newurl):
            raise ValueError("Unexpected release redirect")
        return super().redirect_request(req, fp, code, msg, headers, newurl)
opener = urllib.request.build_opener(Redirect())
def get(url):
    if not safe(url):
        raise ValueError("Unexpected release source")
    return opener.open(urllib.request.Request(url, headers={"User-Agent": "J-WOO-private-model-review/1.0"}), timeout=60)
with get(api) as response:
    raw = response.read(1024 * 1024 + 1)
    if len(raw) > 1024 * 1024:
        raise ValueError("Metadata limit")
    release = json.loads(raw)
if release["tag_name"] != tag or release["draft"]:
    raise ValueError("Wrong release")
assets = release["assets"]
print(json.dumps({"release": release["html_url"], "assets": [{"name": a["name"], "bytes": a["size"], "digest": a.get("digest"), "url": a["browser_download_url"]} for a in assets]}))
# Identity confirmed from the official release API, not a fuzzy archive match.
expected_name = "TIGER_DS_v106_PACK.zip"
expected_size = 555302285
packs = [a for a in assets if a["name"] == expected_name]
if len(packs) != 1:
    raise ValueError("Expected exact published asset")
a = packs[0]
url = a["browser_download_url"]
expected_url = "https://github.com/" + owner_repo + "/releases/download/" + tag + "/" + expected_name
if url != expected_url or a["size"] != expected_size:
    raise ValueError("Published asset identity or size changed")
with tempfile.TemporaryDirectory(prefix="jwoo-tiger-audit-") as directory:
    p = pathlib.Path(directory) / "archive.zip"
    h = hashlib.sha256()
    count = 0
    with get(url) as response, p.open("xb") as output:
        while True:
            data = response.read(1024 * 1024)
            if not data:
                break
            count += len(data)
            if count > a["size"]:
                raise ValueError("Asset exceeds expected size")
            h.update(data)
            output.write(data)
    if count != a["size"] or a.get("digest") and a["digest"] != "sha256:" + h.hexdigest():
        raise ValueError("Asset mismatch")
    print(json.dumps({"status":"OFFICIAL_RELEASE_BYTES_REVIEWED","name":a["name"],"bytes":count,"sha256":h.hexdigest(),"publisherDigestVerified":bool(a.get("digest"))}))
    # Inspect nested archives in private temporary files, not by extracting
    # arbitrary archive member paths. Report independent hashes of components
    # needed for a future immutable install catalog. No repacking of weights.
    limits = {"entries": 0, "bytes": 0}
    def inspect(archive, label, depth=0):
        with zipfile.ZipFile(archive) as z:
            entries = z.infolist()
            limits["entries"] += len(entries)
            limits["bytes"] += sum(x.file_size for x in entries)
            if limits["entries"] > 20000 or limits["bytes"] > 8 * 1024**3:
                raise ValueError("Cumulative archive limits")
            names = set()
            for i, x in enumerate(entries):
                n = x.filename.replace("\\", "/")
                parts = pathlib.PurePosixPath(n).parts
                if n.startswith("/") or any(t == ".." or ":" in t for t in parts) or stat.S_ISLNK(x.external_attr >> 16) or n.casefold() in names:
                    raise ValueError("Unsafe archive member")
                names.add(n.casefold())
                if x.is_dir():
                    continue
                base = pathlib.PurePosixPath(n).name.lower()
                member = label + "::" + n
                if base.endswith((".zip", ".oudep")):
                    if depth != 0 or not 0 < x.file_size <= 2 * 1024**3:
                        raise ValueError("Unexpected nesting or member size")
                    dest = pathlib.Path(directory) / ("component-" + str(i) + ".zip")
                    digest = hashlib.sha256()
                    actual = 0
                    with z.open(x) as source, dest.open("xb") as out:
                        while True:
                            block = source.read(1024 * 1024)
                            if not block:
                                break
                            actual += len(block)
                            if actual > x.file_size:
                                raise ValueError("Nested member size changed")
                            digest.update(block)
                            out.write(block)
                    if actual != x.file_size:
                        raise ValueError("Incomplete nested member")
                    print(json.dumps({"component": member, "bytes": actual, "sha256": digest.hexdigest()}))
                    try:
                        inspect(dest, member, depth+1)
                    finally:
                        dest.unlink()
                elif base.endswith((".dll", ".exe", ".7z", ".rar", ".dylib", ".so")):
                    print(json.dumps({"review_member": member, "bytes": x.file_size}))
                elif base in ("dsconfig.yaml", "character.yaml", "phonemes.txt", "dsdict-ko.yaml", "vocoder.yaml") or re.search(r"readme|license|terms|guide|install", base):
                    if x.file_size <= 131072:
                        raw = z.read(x)
                        selected = [line.strip()[:180] for line in raw.decode("utf-8-sig", errors="replace").splitlines() if re.search(r"korean|phonemizer|vocoder|install|commercial|license|credit|redistribut|languages|language_id|alias|dictionary", line, re.I)][:18]
                        print(json.dumps({"metadata": member, "sha256": hashlib.sha256(raw).hexdigest(), "selected": selected}))
    inspect(p, expected_name)
    print("TIGER_ARCHIVE_REVIEW_ONLY native_install=NOT_RUN render=NOT_RUN production_enabled=false usage_scope=PRIVATE_NONCOMMERCIAL")
