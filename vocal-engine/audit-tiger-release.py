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
packs = [a for a in assets if re.search(r"pack.*\.zip$", a["name"], re.I)]
if not packs:
    packs = [a for a in assets if a["name"].lower().endswith(".zip")]
if len(packs) != 1:
    raise ValueError("Ambiguous release assets; manual review required")
a = packs[0]
url = a["browser_download_url"]
prefix = "https://github.com/" + owner_repo + "/releases/download/" + tag + "/"
if not url.startswith(prefix) or not 0 < a["size"] <= 2 * 1024**3:
    raise ValueError("Archive identity or size")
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
    with zipfile.ZipFile(p) as z:
        entries = z.infolist()
        if len(entries) > 20000 or sum(x.file_size for x in entries) > 5 * 1024**3:
            raise ValueError("Archive limits")
        names=set()
        for x in entries:
            n=x.filename.replace("\\","/")
            parts=pathlib.PurePosixPath(n).parts
            if n.startswith("/") or any(t==".." or ":" in t for t in parts) or stat.S_ISLNK(x.external_attr>>16) or n.casefold() in names:
                raise ValueError("Unsafe archive member")
            names.add(n.casefold())
            base=pathlib.PurePosixPath(n).name.lower()
            if base.endswith((".zip",".oudep",".dll",".exe",".7z",".rar")):
                print(json.dumps({"review_member": n,"bytes":x.file_size}))
            if base in ("dsconfig.yaml","character.yaml","phonemes.txt","dsdict-ko.yaml") or re.search(r"readme|license|terms",base):
                if not x.is_dir() and x.file_size <= 131072:
                    b=z.read(x)
                    print(json.dumps({"metadata":n,"sha256":hashlib.sha256(b).hexdigest(),"selected":[line.strip()[:180] for line in b.decode("utf-8-sig",errors="replace").splitlines() if re.search(r"korean|phonemizer|vocoder|install|commercial|license|credit|redistribut|languages|language_id",line,re.I)][:12]}))
    print("TIGER_ARCHIVE_REVIEW_ONLY native_install=NOT_RUN render=NOT_RUN production_enabled=false usage_scope=PRIVATE_NONCOMMERCIAL")
